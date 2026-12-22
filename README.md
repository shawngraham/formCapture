# FormCapture for Supernote (Manta / Nomad)

FormCapture turns handwritten notes written over custom PDF form templates into structured **JSON** and **CSV** exports. You map the form fields once per PDF template, and the device remembers that template across future notes.

---

## Requirements

- **Custom PDF template:** FormCapture works on pages using a custom PDF background (`Note settings → Template → Custom`). Built-in templates and blank pages are not supported.
- **File permissions:** On first launch, choose **Always allow** when prompted for file access. (*"Allow this time only"* expires when the plugin closes and will prompt you again on the next open.)

---

## 1. Map a Template (First Time Only)

1. Create or open a note and apply your custom **PDF template**.
2. Tap the **FormCapture** icon in the plugin toolbar.
3. Drag a box over each form field on the template image.
4. For each box, fill in:
   - **Label:** Human-readable field name (e.g. `Context No.`).
   - **Key:** Export column / JSON key (auto-generated from the label, e.g. `context_no`).
   - **Type:**
     - `text` — single line of handwriting or typed text
     - `multiline` — multi-line handwriting or text
     - `number` — numeric values
     - `date` — dates (day-first `DD/MM/YYYY` or `YYYY-MM-DD` → ISO `YYYY-MM-DD`)
     - `checkbox` — any ink inside the box = `true`; empty = `false`
   - **Required:** Flags the field in the quality report if left blank.
5. To adjust a field later, tap its box on the template (or **Edit** in the list) and use **Redraw box**, **Done**, or **Delete field**.
6. Give the template a name and tap **Save template**.

> **Where templates are stored:** Field maps are saved in the plugin's private storage and backed up to `MyStyle/FormCapture/` on your Supernote so they persist across notes.

---

## 2. Export Data

1. Open a filled-in note on any page that uses a mapped template and tap the **FormCapture** icon.
2. Choose an action:
   - **Preview this page:** Dry-run recognition on the current page without writing any files.
   - **Export all pages:** Saves the note, scans every page that uses this template, and extracts each field page by page. *(Do not touch the screen while pages flip automatically.)*
   - **Edit fields:** Modify the template's field boxes or types.

---

## 3. Output Files

Exports are written to your device's **`EXPORT`** folder using the note name and timestamp:

- **`<note>_<timestamp>.csv`**  
  Clean table with `page` followed by one column per field key (with a UTF-8 BOM for Excel compatibility).
- **`<note>_<timestamp>.json`**  
  Clean JSON document containing template metadata, source info, and one `fields` object (`key: value`) per matched page.
- **`<note>_<timestamp>_export_quality_report.json`**  
  Audit report containing:
  - `summary` (`needsReview` count, `statusCounts`, and warnings such as blank required fields)
  - Per-page, per-field `raw` recognizer text, `status` (`ok`, `empty`, `ink_but_empty_result`, `unparsed`, `error`, `cancelled`), element counts, and diagnostic messages.