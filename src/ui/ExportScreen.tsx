import React, { useEffect, useRef, useState } from 'react';
import { ScrollView, View } from 'react-native';
import { previewCurrentPage, runExport, type Progress } from '../export/exportEngine';
import { writeExportFiles } from '../io/exporter';
import { getExportDir, rnfsIO } from '../io/rnfsIO';
import { createLiveDeps } from '../sdk/liveDeps';
import type { ExportSummary, FieldResult, TemplateManifest } from '../types';
import { Body, Btn, Row, Screen, Small, Title } from './common';

interface Props {
  notePath: string;
  manifest: TemplateManifest;
  /** One-line message from the previous screen, e.g. 'Saved ...'. */
  notice?: string;
  onBusyChange?: (busy: boolean) => void;
  onEditFields: () => void;
  onClose: () => void;
}

interface Outcome {
  summary: ExportSummary;
  jsonName: string;
  csvName: string;
  qualityReportName: string;
  dir: string;
}

const baseName = (p: string): string => p.slice(p.lastIndexOf('/') + 1);

const show = (r: FieldResult): string => {
  switch (r.status) {
    case 'ok':
      return r.value === null || r.value === '' ? '(blank)' : String(r.value);
    case 'empty':
      return '(blank)';
    case 'unparsed':
      return `"${r.raw}"  (could not read as ${r.type})`;
    case 'ink_but_empty_result':
      return '(ink present, recognizer returned nothing)';
    case 'cancelled':
      return '(cancelled)';
    default:
      return `(error${r.message ? `: ${r.message}` : ''})`;
  }
};

export default function ExportScreen({
  notePath,
  manifest,
  notice,
  onBusyChange,
  onEditFields,
  onClose,
}: Props): React.JSX.Element {
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<Progress | null>(null);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState<{ lines: string[]; message?: string } | null>(null);
  const cancelRef = useRef(false);

  useEffect(() => {
    onBusyChange?.(busy);
  }, [busy, onBusyChange]);

  const reset = (): void => {
    setError(null);
    setOutcome(null);
    setPreview(null);
    setProgress(null);
    cancelRef.current = false;
  };

  const doExport = async (): Promise<void> => {
    reset();
    setBusy(true);
    const deps = createLiveDeps(notePath);
    try {
      const { records, summary } = await runExport(manifest, deps, {
        shouldCancel: () => cancelRef.current,
        onProgress: setProgress,
      });
      if (records.length === 0) {
        setError(
          summary.pagesMatched === 0
            ? 'No page in this note uses the template these fields were drawn for. Nothing was written.'
            : 'No pages could be read. Nothing was written.',
        );
        return;
      }
      const dir = await getExportDir();
      const files = await writeExportFiles(rnfsIO, dir, notePath, manifest, records, { summary });
      setOutcome({
        summary,
        jsonName: baseName(files.jsonPath),
        csvName: baseName(files.csvPath),
        qualityReportName: baseName(files.qualityReportPath),
        dir,
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
      setProgress(null);
    }
  };

  const doPreview = async (): Promise<void> => {
    reset();
    setBusy(true);
    try {
      const res = await previewCurrentPage(manifest, createLiveDeps(notePath), {
        shouldCancel: () => cancelRef.current,
      });
      if (!res.record) {
        setPreview({ lines: [], message: res.message ?? 'Nothing to preview.' });
      } else {
        const rec = res.record;
        setPreview({
          lines: manifest.fields.map(f => {
            const r = rec.fields[f.exportKey];
            return `${f.label}: ${r ? show(r) : '(not read)'}`;
          }),
        });
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const cancel = (): void => {
    cancelRef.current = true;
    createLiveDeps(notePath)
      .cancelRecognize()
      .catch(() => undefined);
  };

  return (
    <Screen>
      <Title>Export: {manifest.name}</Title>
      <Small>
        {manifest.fields.length} field{manifest.fields.length === 1 ? '' : 's'}
      </Small>
      {notice && <Body bold>{notice}</Body>}
      <View style={{ height: 8 }} />

      <Row>
        <Btn label="Export all pages" primary disabled={busy} onPress={doExport} />
        <Btn label="Preview this page" disabled={busy} onPress={doPreview} />
      </Row>
      <Row>
        <Btn label="Edit fields" disabled={busy} onPress={onEditFields} />
        <Btn label="Close" disabled={busy} onPress={onClose} />
      </Row>

      {busy && (
        <View>
          <Body bold>
            {progress && progress.phase === 'reading'
              ? `Reading page ${progress.page + 1} (${progress.matchedIndex} of ${progress.matchedTotal}), field ${progress.fieldIndex} of ${progress.fieldTotal}: ${progress.fieldLabel}`
              : progress && progress.phase === 'scanning'
                ? 'Checking pages…'
                : 'Working…'}
          </Body>
          <Small>The page may flip while fields are read. Please do not touch the screen.</Small>
          <Btn label="Cancel" onPress={cancel} />
        </View>
      )}

      <ScrollView>
        {error && <Body bold>! {error}</Body>}

        {outcome && (
          <View>
            <Body bold>{outcome.summary.cancelled ? 'Cancelled. Partial export written:' : 'Export written:'}</Body>
            <Body>{outcome.jsonName}</Body>
            <Body>{outcome.csvName}</Body>
            <Body>{outcome.qualityReportName}</Body>
            <Small>in {outcome.dir}</Small>
            <Small>
              {outcome.summary.records} page{outcome.summary.records === 1 ? '' : 's'} exported
              {' of '}
              {outcome.summary.pagesInNote} in the note.
            </Small>
            {outcome.summary.needsReview > 0 && (
              <Body bold>
                {outcome.summary.needsReview} field{outcome.summary.needsReview === 1 ? '' : 's'} need checking: see{' '}
                {outcome.qualityReportName} for raw text and field statuses.
              </Body>
            )}
            {outcome.summary.warnings.slice(0, 8).map(w => (
              <Small key={w}>• {w}</Small>
            ))}
            {outcome.summary.warnings.length > 8 && <Small>…and {outcome.summary.warnings.length - 8} more.</Small>}
          </View>
        )}

        {preview && (
          <View>
            <Body bold>Preview of this page (nothing written)</Body>
            {preview.message && <Body>{preview.message}</Body>}
            {preview.lines.map(l => (
              <Body key={l}>{l}</Body>
            ))}
          </View>
        )}
      </ScrollView>
    </Screen>
  );
}