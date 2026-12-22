import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Image,
  KeyboardAvoidingView,
  PanResponder,
  Platform,
  ScrollView,
  Text,
  TextInput,
  View,
  useWindowDimensions,
  type GestureResponderEvent,
  type PanResponderGestureState,
} from 'react-native';
import { PluginFileAPI } from 'sn-plugin-lib';
import { fitPage, isUsableRect, rectFromDrag, toDisplayRect } from '../core/geometry';
import {
  isValidKey,
  keyFromLabel,
  newField,
  templateIdFromName,
  uniqueKey,
  validateManifest,
} from '../core/manifest';
import { deleteMatching, getPrivateDir, rnfsIO } from '../io/rnfsIO';
import { joinPath } from '../io/fileIO';
import { unwrap, unwrapOk } from '../sdk/response';
import type { ManifestStore } from '../store/manifestStore';
import { FIELD_TYPES, type FieldDef, type FieldType, type PageSize, type Rect, type TemplateInfo, type TemplateManifest } from '../types';
import { Body, Btn, C, Row, Small, Title, s } from './common';

interface Props {
  notePath: string;
  page: number;
  tpl: TemplateInfo;
  existing: TemplateManifest | null;
  store: ManifestStore;
  onDirtyChange?: (dirty: boolean) => void;
  onSaved: (m: TemplateManifest, note: string) => void;
  onClose: () => void;
}

interface Draft {
  id: string | null;
  label: string;
  key: string;
  keyTouched: boolean;
  type: FieldType;
  required: boolean;
  rectNorm: Rect;
}

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

const TYPE_HELP: Record<FieldType, string> = {
  text: 'one line of writing',
  number: 'a number',
  date: 'day/month/year',
  multiline: 'several lines',
  checkbox: 'a tick box (any ink = ticked)',
};

export default function FieldDesigner({
  notePath,
  page,
  tpl,
  existing,
  store,
  onDirtyChange,
  onSaved,
  onClose,
}: Props): React.JSX.Element {
  const win = useWindowDimensions();
  const [boxSize, setBoxSize] = useState<PageSize | null>(null);
  const [pageSize, setPageSize] = useState<PageSize | null>(null);
  const [backdrop, setBackdrop] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [fields, setFields] = useState<FieldDef[]>(existing?.fields ?? []);
  const [name, setName] = useState<string>(existing?.name ?? '');
  const [draft, setDraft] = useState<Draft | null>(null);
  const [dragRect, setDragRect] = useState<Rect | null>(null);
  const [dragging, setDragging] = useState(false);
  const [repositioningId, setRepositioningId] = useState<string | null>(null);
  const [problems, setProblems] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);

  const initialJson = useRef(JSON.stringify({ name: existing?.name ?? '', fields: existing?.fields ?? [] }));
  const isDirty = useMemo(
    () => JSON.stringify({ name, fields }) !== initialJson.current || draft !== null,
    [name, fields, draft],
  );
  useEffect(() => {
    onDirtyChange?.(isDirty);
  }, [isDirty, onDirtyChange]);

  const load = useCallback(async () => {
    setLoadError(null);
    try {
      const size = unwrap<PageSize>('getPageSize', await PluginFileAPI.getPageSize(notePath, page));
      setPageSize({ width: size.width, height: size.height });

      const priv = await getPrivateDir();
      if (!priv) {
        throw new Error('The device did not report a private folder for the plugin.');
      }
      const dir = joinPath(priv, 'tmp');
      await rnfsIO.mkdirp(dir);
      await deleteMatching(dir, 'backdrop-');

      const safe = String(tpl.md5).replace(/[^A-Za-z0-9]/g, '').slice(0, 40) || 'template';
      const png = joinPath(dir, `backdrop-${safe}-${Date.now()}.png`);
      unwrapOk('generateNoteTemplatePng', await PluginFileAPI.generateNoteTemplatePng(notePath, page, png));
      setBackdrop(png);
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : String(e));
    }
  }, [notePath, page, tpl.md5]);

  useEffect(() => {
    load();
  }, [load]);

  // Fit the template preview to almost the full screen (both Manta and Nomad),
  // reserving only enough vertical space for the header and one-line prompt.
  const displayed: PageSize = useMemo(() => {
    const ps = pageSize ?? { width: 3, height: 4 };
    const availW = Math.max(200, (boxSize?.width ?? win.width) - 36);
    const availH = Math.max(300, (boxSize?.height ?? win.height) - 110);
    return fitPage(ps, availW, availH);
  }, [pageSize, boxSize, win.width, win.height]);

  const displayedRef = useRef(displayed);
  displayedRef.current = displayed;
  const startRef = useRef<{ x: number; y: number } | null>(null);
  const draftingRef = useRef(false);
  draftingRef.current = draft !== null;
  const fieldsRef = useRef(fields);
  fieldsRef.current = fields;
  const repositioningIdRef = useRef<string | null>(null);
  repositioningIdRef.current = repositioningId;

  const beginDraft = useCallback((rect: Rect) => {
    const taken = fieldsRef.current.map(f => f.exportKey);
    setDraft({
      id: null,
      label: '',
      key: uniqueKey('', taken),
      keyTouched: false,
      type: 'text',
      required: false,
      rectNorm: rect,
    });
  }, []);
  const beginDraftRef = useRef(beginDraft);
  beginDraftRef.current = beginDraft;

  const editField = useCallback((f: FieldDef): void => {
    setRepositioningId(null);
    setDraft({
      id: f.id,
      label: f.label,
      key: f.exportKey,
      keyTouched: true,
      type: f.type,
      required: f.required,
      rectNorm: f.rectNorm,
    });
  }, []);
  const editFieldRef = useRef(editField);
  editFieldRef.current = editField;

  const pan = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => !draftingRef.current,
      onMoveShouldSetPanResponder: () => !draftingRef.current,
      onPanResponderGrant: (e: GestureResponderEvent) => {
        const d = displayedRef.current;
        startRef.current = {
          x: clamp(e.nativeEvent.locationX, 0, d.width),
          y: clamp(e.nativeEvent.locationY, 0, d.height),
        };
        setDragging(true);
        setDragRect(rectFromDrag(startRef.current, startRef.current, d));
      },
      onPanResponderMove: (_e: GestureResponderEvent, g: PanResponderGestureState) => {
        const a = startRef.current;
        if (!a) {
          return;
        }
        const d = displayedRef.current;
        const b = { x: clamp(a.x + g.dx, 0, d.width), y: clamp(a.y + g.dy, 0, d.height) };
        setDragRect(rectFromDrag(a, b, d));
      },
      onPanResponderRelease: (_e: GestureResponderEvent, g: PanResponderGestureState) => {
        const a = startRef.current;
        startRef.current = null;
        setDragging(false);
        setDragRect(null);
        if (!a) {
          return;
        }
        const d = displayedRef.current;
        const b = { x: clamp(a.x + g.dx, 0, d.width), y: clamp(a.y + g.dy, 0, d.height) };
        const rect = rectFromDrag(a, b, d);

        if (isUsableRect(rect, d)) {
          const targetId = repositioningIdRef.current;
          if (targetId) {
            setFields(prev => prev.map(f => (f.id === targetId ? { ...f, rectNorm: rect } : f)));
            setRepositioningId(null);
            setProblems([]);
          } else {
            beginDraftRef.current(rect);
          }
          return;
        }

        if (!repositioningIdRef.current) {
          const nx = b.x / d.width;
          const ny = b.y / d.height;
          const list = fieldsRef.current;
          for (let i = list.length - 1; i >= 0; i -= 1) {
            const r = list[i].rectNorm;
            if (nx >= r.left && nx <= r.right && ny >= r.top && ny <= r.bottom) {
              editFieldRef.current(list[i]);
              break;
            }
          }
        }
      },
      onPanResponderTerminate: () => {
        startRef.current = null;
        setDragging(false);
        setDragRect(null);
      },
    }),
  ).current;

  const otherKeys = (id: string | null): string[] => fields.filter(f => f.id !== id).map(f => f.exportKey);

  const setLabel = (label: string): void => {
    if (!draft) {
      return;
    }
    const key = draft.keyTouched ? draft.key : uniqueKey(keyFromLabel(label), otherKeys(draft.id));
    setDraft({ ...draft, label, key });
  };

  const draftError = (): string | null => {
    if (!draft) {
      return null;
    }
    const k = draft.key.trim();
    if (!isValidKey(k)) {
      return 'Key must start with a letter or _ and use only letters, digits and _.';
    }
    if (otherKeys(draft.id).includes(k)) {
      return `Key "${k}" is already used by another field.`;
    }
    return null;
  };

  const commitDraft = (): void => {
    if (!draft || draftError()) {
      return;
    }
    const key = draft.key.trim();
    const label = draft.label.trim() || key;
    if (draft.id === null) {
      const f = newField(label, draft.type, key, draft.rectNorm);
      setFields([...fields, { ...f, required: draft.required }]);
    } else {
      setFields(
        fields.map(f =>
          f.id === draft.id ? { ...f, label, exportKey: key, type: draft.type, required: draft.required } : f,
        ),
      );
    }
    setDraft(null);
    setProblems([]);
  };

  const removeField = (id: string): void => {
    setFields(fields.filter(f => f.id !== id));
    if (repositioningId === id) {
      setRepositioningId(null);
    }
    setDraft(null);
  };

  const save = async (): Promise<void> => {
    if (!pageSize) {
      return;
    }
    const now = new Date().toISOString();
    const finalName = name.trim() || tpl.name || 'Form';
    const manifest: TemplateManifest = {
      schemaVersion: 1,
      templateId: existing?.templateId ?? templateIdFromName(finalName),
      name: finalName,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
      templateMd5: String(tpl.md5),
      templateName: tpl.name,
      referencePageSize: pageSize,
      fields,
    };
    const found = validateManifest(manifest);
    if (found.length > 0) {
      setProblems(found.map(p => p.message));
      return;
    }
    setProblems([]);
    setSaving(true);
    try {
      const out = await store.save(manifest);
      const note =
        out.primaryOk && out.backupOk
          ? ''
          : ' (only one copy could be written; a backup will be retried next save)';
      onSaved(
        manifest,
        `Saved "${finalName}" with ${fields.length} field${fields.length === 1 ? '' : 's'}.${note}`,
      );
    } catch (e) {
      setProblems([e instanceof Error ? e.message : String(e)]);
    } finally {
      setSaving(false);
    }
  };

  const err = draftError();
  const repositioningField = repositioningId ? fields.find(f => f.id === repositioningId) ?? null : null;

  return (
    <KeyboardAvoidingView
      style={s.screen}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      onLayout={e => {
        const { width, height } = e.nativeEvent.layout;
        if (width > 0 && height > 0) {
          setBoxSize(prev => (prev && prev.width === width && prev.height === height ? prev : { width, height }));
        }
      }}>
      <ScrollView
        scrollEnabled={!dragging && draft === null}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingBottom: 24 }}>
        <Row style={{ justifyContent: 'space-between' }}>
          <Title>{existing ? 'Edit fields' : 'Set fields'}</Title>
          <Small>Scroll down to name & save</Small>
        </Row>

        {repositioningField ? (
          <Row style={{ justifyContent: 'space-between' }}>
            <Body bold>Draw a new box for "{repositioningField.label}".</Body>
            <Btn
              label="Cancel redraw"
              onPress={() => setRepositioningId(null)}
              style={{ minHeight: 40, paddingVertical: 4 }}
            />
          </Row>
        ) : (
          <Body>Drag a box over each field, or tap an existing box to edit it.</Body>
        )}

        {loadError ? (
          <View>
            <Body bold>Could not load the form: {loadError}</Body>
            <Row>
              <Btn label="Try again" onPress={load} />
              <Btn label="Close" onPress={onClose} />
            </Row>
          </View>
        ) : (
          <View style={{ alignItems: 'center', marginVertical: 6 }}>
            <View style={{ width: displayed.width, height: displayed.height, borderWidth: 2, borderColor: C.ink }}>
              {backdrop && (
                <Image
                  source={{ uri: `file://${backdrop}` }}
                  style={{ width: displayed.width, height: displayed.height }}
                  resizeMode="stretch"
                />
              )}
              {fields.map((f, i) => {
                const r = toDisplayRect(f.rectNorm, displayed);
                const isRedrawing = f.id === repositioningId;
                return (
                  <View
                    key={f.id}
                    pointerEvents="none"
                    style={{
                      position: 'absolute',
                      left: r.left,
                      top: r.top,
                      width: r.right - r.left,
                      height: r.bottom - r.top,
                      borderWidth: 3,
                      borderColor: isRedrawing ? C.grey : C.ink,
                      borderStyle: isRedrawing ? 'dashed' : 'solid',
                    }}>
                    <Text
                      style={{
                        backgroundColor: isRedrawing ? C.grey : C.ink,
                        color: C.paper,
                        fontSize: 14,
                        fontWeight: '700',
                        alignSelf: 'flex-start',
                        paddingHorizontal: 4,
                      }}>
                      {i + 1}
                    </Text>
                  </View>
                );
              })}
              {dragRect && (
                <View
                  pointerEvents="none"
                  style={{
                    position: 'absolute',
                    left: dragRect.left * displayed.width,
                    top: dragRect.top * displayed.height,
                    width: (dragRect.right - dragRect.left) * displayed.width,
                    height: (dragRect.bottom - dragRect.top) * displayed.height,
                    borderWidth: 3,
                    borderColor: C.ink,
                    borderStyle: 'dashed',
                  }}
                />
              )}
              <View style={{ position: 'absolute', left: 0, top: 0, right: 0, bottom: 0 }} {...pan.panHandlers} />
            </View>
          </View>
        )}

        <View style={{ marginVertical: 4 }}>
          {fields.length === 0 ? (
            <Small>No fields yet.</Small>
          ) : (
            fields.map((f, i) => (
              <Row key={f.id} style={{ justifyContent: 'space-between' }}>
                <Body>
                  {i + 1}. {f.label}  →  {f.exportKey}  ({f.type}
                  {f.required ? ', required' : ''})
                </Body>
                <Btn label="Edit" onPress={() => editField(f)} style={{ minHeight: 40, paddingVertical: 4 }} />
              </Row>
            ))
          )}
        </View>

        <TextInput
          style={s.input}
          value={name}
          onChangeText={setName}
          placeholder={`Template name (e.g. ${tpl.name || 'Context sheet'})`}
          placeholderTextColor={C.grey}
        />
        {problems.map(p => (
          <Body key={p} bold>
            ! {p}
          </Body>
        ))}
        <Row>
          <Btn
            label={saving ? 'Saving…' : 'Save template'}
            primary
            disabled={saving || !pageSize || repositioningId !== null}
            onPress={save}
          />
          <Btn label="Cancel" onPress={onClose} />
        </Row>
      </ScrollView>

      {draft && (
        <View
          style={{
            position: 'absolute',
            left: 0,
            right: 0,
            top: 0,
            bottom: 0,
            backgroundColor: C.paper,
          }}>
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 16, paddingBottom: 32 }}>
            <Title>{draft.id === null ? 'Name this field' : 'Edit field'}</Title>
            <Small>Label (what it is called on the form)</Small>
            <TextInput
              style={s.input}
              value={draft.label}
              onChangeText={setLabel}
              autoFocus
              placeholder="e.g. Context No."
              placeholderTextColor={C.grey}
            />
            <Small>Key (the JSON key and CSV column name)</Small>
            <TextInput
              style={s.input}
              value={draft.key}
              onChangeText={t => setDraft({ ...draft, key: t, keyTouched: true })}
              autoCapitalize="none"
              autoCorrect={false}
              placeholder="e.g. context_no"
              placeholderTextColor={C.grey}
            />
            {err && <Body bold>! {err}</Body>}
            <Small>Type: {TYPE_HELP[draft.type]}</Small>
            <Row>
              {FIELD_TYPES.map(t => (
                <Btn key={t} label={t} primary={draft.type === t} onPress={() => setDraft({ ...draft, type: t })} />
              ))}
            </Row>
            <Row>
              <Btn
                label={draft.required ? '☑ Required' : '☐ Required'}
                onPress={() => setDraft({ ...draft, required: !draft.required })}
              />
            </Row>
            <Row style={{ marginTop: 8 }}>
              <Btn label="Done" primary disabled={!!err || draft.key.trim() === ''} onPress={commitDraft} />
              {draft.id !== null && (
                <Btn
                  label="Redraw box"
                  onPress={() => {
                    setRepositioningId(draft.id);
                    setDraft(null);
                  }}
                />
              )}
              <Btn label="Cancel" onPress={() => setDraft(null)} />
              {draft.id !== null && <Btn label="Delete field" onPress={() => removeField(draft.id as string)} />}
            </Row>
          </ScrollView>
        </View>
      )}
    </KeyboardAvoidingView>
  );
}