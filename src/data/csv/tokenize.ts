/**
 * CSV tokenizer. Pure — string in, rows of raw strings out, no file I/O and no
 * knowledge of any particular export's columns.
 *
 * This exists because the real Hevy export quotes date fields that contain a
 * comma — `"16 Mar 2026, 17:36"` — so `line.split(',')` shifts every column
 * after `start_time` by one and silently reads `end_time` as a weight. The
 * reference's exporter quotes with the same rules (`cell`, line 479), so this
 * is the exact inverse of it.
 *
 * Handled: quoted fields, `""` as an escaped quote inside a quoted field,
 * literal newlines inside quoted fields, CRLF / LF / lone-CR line endings, a
 * trailing newline, a UTF-8 BOM.
 *
 * **Blank-line policy:** a line that holds nothing at all (no commas, no
 * quotes) is dropped rather than emitted as `['']`. That covers a trailing
 * newline, trailing blank lines, and the blank separator line the program
 * export writes before `last_completed` with one rule. A line of `,,` is three
 * real empty fields and is kept; a line holding only `""` is a quoted empty
 * field and is kept. Both parsers additionally filter empty rows themselves, so
 * this policy is a tested convenience, not a dependency.
 */

export function tokenizeCsv(input: string): string[][] {
  const text = input.charCodeAt(0) === 0xfeff ? input.slice(1) : input

  const rows: string[][] = []
  let row: string[] = []
  let field = ''
  let inQuotes = false
  /** Did any field on this row use quotes? Keeps a lone `""` line alive. */
  let rowQuoted = false

  const endField = (): void => {
    row.push(field)
    field = ''
  }

  const endRow = (): void => {
    endField()
    const blank = !rowQuoted && row.length === 1 && row[0] === ''
    if (!blank) rows.push(row)
    row = []
    rowQuoted = false
  }

  let i = 0
  while (i < text.length) {
    // `charAt` rather than `text[i]` so `noUncheckedIndexedAccess` doesn't
    // force a non-null assertion on every character.
    const ch = text.charAt(i)

    if (inQuotes) {
      if (ch === '"') {
        if (text.charAt(i + 1) === '"') {
          field += '"'
          i += 2
          continue
        }
        inQuotes = false
        i += 1
        continue
      }
      if (ch === '\r') {
        // Normalise an embedded CRLF to LF so a field's content doesn't depend
        // on which platform wrote the file.
        field += '\n'
        i += text.charAt(i + 1) === '\n' ? 2 : 1
        continue
      }
      field += ch
      i += 1
      continue
    }

    if (ch === '"') {
      inQuotes = true
      rowQuoted = true
      i += 1
      continue
    }
    if (ch === ',') {
      endField()
      i += 1
      continue
    }
    if (ch === '\r') {
      i += text.charAt(i + 1) === '\n' ? 2 : 1
      endRow()
      continue
    }
    if (ch === '\n') {
      i += 1
      endRow()
      continue
    }

    field += ch
    i += 1
  }

  // Flush a final row only if the file didn't end on a line break. An
  // unterminated quote keeps whatever was read rather than throwing — a
  // truncated export should still import the rows that are intact.
  if (field !== '' || row.length > 0 || rowQuoted || inQuotes) endRow()

  return rows
}

/** True for a row with no content at all — `[]`, `['']`, `['', '  ']`. */
export function isEmptyRow(row: readonly string[]): boolean {
  return row.every((cell) => cell.trim() === '')
}

/**
 * Header row → column index, lowercased and trimmed. First occurrence wins, so
 * a duplicated column name can't shadow the one carrying data.
 */
export function headerIndex(header: readonly string[]): Map<string, number> {
  const map = new Map<string, number>()
  header.forEach((name, i) => {
    const key = name.trim().toLowerCase()
    if (key !== '' && !map.has(key)) map.set(key, i)
  })
  return map
}

/**
 * Read a cell by column name. Returns `''` for a column this file doesn't have
 * and for a row that is short — a ragged row is a thing to handle, not assert
 * away.
 */
export function cellByName(
  row: readonly string[],
  columns: Map<string, number>,
  name: string,
): string {
  const i = columns.get(name)
  if (i === undefined) return ''
  const value = row[i]
  return value === undefined ? '' : value.trim()
}

/** First of `names` present in the header, or `undefined`. */
export function firstPresent(
  columns: Map<string, number>,
  names: readonly string[],
): string | undefined {
  return names.find((name) => columns.has(name))
}

/** `parseFloat`, with blank / unparseable / non-finite coerced to 0. */
export function toNumber(raw: string): number {
  const n = Number.parseFloat(raw.trim())
  return Number.isFinite(n) ? n : 0
}
