# Kyoka design theme: 証紙 (shōshi)

This file is the theme of the app. All screens follow it. The app has one
component system. A screen does not make its own style for a control: it uses
a component from the "Components" table.

## Idea

Licensed anime goods in Japan carry a 版権証紙: a small serial-numbered seal
sticker from the rights holder. Fans know it. It is the sign that says
"official". Kyoka gives each approved fan work a digital 証紙. The serial on
the seal is the onchain record.

The second source is doujin print culture: two-ink print, red and indigo, on
white stock. The goods in phase 1 are stickers, icons, and wallpapers, so the
shop looks like a sticker sheet.

The 証紙 seal is the one bold element. All other parts stay quiet.

## Tokens

All values are CSS variables in `:root` of `app/public/app.css`. A rule
outside `:root` uses a token when a token exists. It does not use a raw hex
color.

### Color

| Name | Token | Hex | Use |
|---|---|---|---|
| Shu red (main) | `--shu` | `#E61D1D` | The seal, the mark, the primary button, page titles |
| Paper (secondary) | `--paper` | `#FBF4F4` | Page background, hover fill |
| Deep red (accent) | `--deep` | `#C52516` | Links, the pressed state of the primary button |
| Sheet | `--sheet` | `#FFFFFF` | Panels, tiles, controls, text on Shu red or Indigo |
| Indigo | `--indigo` | `#1E2A78` | All body text, borders, the wordmark, the selected state |
| Lemon | `--lemon` | `#FFE14A` | Money, and "this needs you" |
| Line | `--line` | `#D9CFCF` | Hairlines, disabled borders |

Indigo has three opacity steps: `--indigo-70` (secondary text),
`--indigo-45` (disabled text, placeholder, the dialog scrim), and
`--indigo-25` (the Kyoka share, the info bar, the empty slot).

Rules:
- Red is the color of the seal ink (朱). It means "official" and "act here". Keep it to the seal, the mark, page titles, and one primary button per view. Do not fill large areas with red.
- Body text is Indigo. Do not use black or grey text.
- Small red text is Deep red, not Shu red. Shu red on Paper has a contrast of 4.2:1, which is too low for small text. Deep red on Paper has 5.3:1.
- Text on a Shu red fill is Sheet white, at 15px bold or larger.
- Red is the brand, so red cannot mean "error". An error is an Indigo note with the alert icon.
- No gradients. No soft grey shadows. Depth comes from the two-ink offset only.

### Space, type, shape

| Token | Values |
|---|---|
| Space `--s1` to `--s7` | 4, 8, 12, 16, 24, 32, 48 px |
| Type `--f13` to `--f32` | 13, 15, 18, 24, 32 px |
| Radius | `--r` 6px (controls and panels), `--r-tile` 14px (tiles and slots), `--r-tag` 2px (tags) |
| Border | `--border`: 1.5px solid Indigo |
| Control height | `--h` 44px (regular), `--h-sm` 32px (small) |

### Type

| Role | Family | Notes |
|---|---|---|
| Display | Dela Gothic One | Page titles, the wordmark, the seal. Sizes 24px and larger only. |
| Text | Zen Kaku Gothic New (400, 500, 700) | All other text, in Japanese and in English |

- Fallback stack: `"Hiragino Sans", "Yu Gothic", sans-serif`.
- Body is 15px with line-height 1.7 for Japanese.
- Numbers use `font-variant-numeric: tabular-nums`. Do not use a monospace family.
- Sentence case in English. No all-caps labels. No letter-spaced eyebrow text.
- Japanese is the default language. English is the second language. Each string exists in both.
- Headings break at the limit of a phrase (`word-break: auto-phrase`) and are balanced. A Japanese word does not break in its middle.
- Yen amounts read `約 750 円` and `about 750 yen`. Do not use the "¥" sign: the text family draws it at full width.

## Components

| Component | Variants | Use |
|---|---|---|
| Button `.btn` | `btn-primary`: Shu red fill, Sheet text, 3px Indigo offset. `btn-secondary`: Sheet fill, Indigo border. `btn-small`: as secondary, 32px high, 13px text. `btn-small btn-icon`: a 32px square with one icon, a hidden text label, and a title. | Each control that does an action. One primary button per view: it is the next step of the user. A link that looks like a button (download) uses the same classes. |
| Segmented `.segmented` | One look. Items are 32px high, 13px bold, with an 8px gap, and they wrap. The selected item (`aria-pressed="true"`) has an Indigo fill and Sheet text. | Each "choose one of a set" control: the language switch, the shop filter, the tabs of my page. |
| Tag `.tag` | Plain: Sheet fill. `tag-lemon`: Lemon fill, for money or "this needs you". `tag-pending`: dashed border, for "in review". | Each small label: the status of a work, the price on a tile, the 購入済み label, the count in the navigation. |
| Panel `.panel` | Plain: 6px radius, 16px padding. `panel-tile`: 14px radius, for a die-cut tile or an image frame. `is-locked`: Line border and 70% text. | Each white surface: tiles, forms, the license slip, the menu, the dialog, tables. |
| Empty slot `.empty` | One look: a dashed Indigo-25 outline with a 14px radius. | Each empty state. The text tells the user the next action. |
| Note `.note` | Info: Indigo-25 bar, no icon. Done `note-ok`: Lemon bar, check icon. Error `note-err`: Indigo bar, alert icon, bold text. | Each message about an action. It sits below the control that caused it. |
| Form field | Order: label (bold), help text `.help` (13px, 70%), control (44px high), then the error note. | Each input, select, textarea, and the file slot. |
| File slot `.drop` | Empty: dashed Indigo outline, upload icon, prompt. With a file: solid outline, thumbnail, file name, size. | The image of a work. The real file input covers the slot, so click, keyboard, and drag-and-drop work. |
| Checkbox | A 20px square with an Indigo border. Checked: Indigo fill with a white check. | Each yes/no choice. |
| Step marker `.step-no` | A 28px circle. Open: Sheet fill with the number. Now: Indigo fill. Done: Lemon fill with the check icon. | The studio checklist and the two steps of a purchase. |
| Link | Deep red, underlined. Shu red on hover. An icon can come before it (back) or after it (external). | Navigation to another page or record. |
| Thumbnail `.thumb` | 72px square, Line border. | A small image of a work in a list or in the file slot. |

### States

The states are the same for all controls.

| State | Look |
|---|---|
| Hover | Sheet controls get a Paper fill. The offset of the primary button grows by 1px. A tile gets a Shu red border. |
| Pressed | The primary button moves 3px, its offset closes, and its fill is Deep red. |
| Selected | Indigo fill, Sheet text. |
| Focus | A 2px Indigo ring with a 2px Sheet gap. |
| Disabled | Sheet fill, Line border, Indigo text at 45%, no offset. |

### Rules for use

- The same action has the same word and the same icon in all places (for example ダウンロード with the download icon).
- Controls of the same role sit in the same place: the back link above the content, the primary action at the bottom of its panel, and the result note below it.
- An icon does not stand alone without a text label. The copy button is the one icon-only control: it has a hidden label, a title, and a live message. It has no box, because it sits inside a line of text: the icon is Indigo at 70%, hover shows the Paper fill, and a done copy shows the check on a Lemon fill.

## Logo

- The mark is a red seal with the character 可 ("permitted"), the last character of 許可. It is a rounded square with a white inner line, as on a hanko. The strokes of 可 are drawn for the mark; they are not a font.
- Behind the red square is an Indigo square with an offset of 3 units to the lower right, and the two are rotated -6 degrees. This is the misregistration of a two-ink print, and the same angle as the 証紙 seal.
- The wordmark is "Kyoka" in Dela Gothic One, Indigo, 26px, to the right of the mark with an 8px gap.
- Clear space: one quarter of the width of the mark on each side.
- The favicon variant (`app/public/brand/favicon.svg`) has no inner line, no offset, and no rotation, and its glyph is 1.2 times larger, so that it reads at 16px.
- Files: `app/public/brand/` (`mark.svg`, `favicon.svg`, `apple-touch-icon.png`, `icon-512.png`). The `Mark` component in `app/web/ui.jsx` draws the top bar and footer mark.

## Icons

- One set, drawn for Kyoka, in `app/web/icon-data.js`. The `Icon` component draws them.
- 20px grid, 1.75px stroke, round caps and joins, no fill. The color is the text color.
- Sizes: 20px in notes and primary buttons, 18px in the navigation and secondary buttons, 16px in small controls.
- An icon is decoration (`aria-hidden`). The text beside it carries the meaning.
- Do not use text characters such as "✓" or "!" as icons.

## The seal (証紙)

- An SVG. Shape: a rounded rectangle, ratio 5:3, with a fine engraved border (two outlines and a ring of short ticks between them).
- Ink: Shu red on Sheet. One color only.
- Content, top to bottom: `公式許可` (Display), the IP name, and the serial `No. 000042`. The serial is the work id. Below the seal, the record hash is a link to the block explorer.
- It sits on the upper right corner of an approved work, rotated -6 degrees, and overlaps the tile edge.
- A work that is not approved never shows a seal. A pending work shows a dashed Indigo outline of the seal with `審査中`.
- Ink texture: the large seal (200px, on the work page) has small gaps in its ink, from a noise mask (`--ink`). A small seal on a tile has no texture, so that its text stays sharp.

## Motion

One motion only: the stamp. When the IP owner approves a work, and when a buyer completes a purchase, the seal presses onto the work (scale 1.6 to 1, 180ms, then a 2-degree settle). `prefers-reduced-motion` removes it. No entrance animation. No transition on hover.

## Layout

- Left-aligned content. Maximum width 1120px. Line length at most 40 Japanese characters or 75 Latin characters.
- The page background has a 24px grid of 1px Line dots, as on a sticker backing sheet.
- Top bar: the mark and the wordmark on the left, then the navigation (icon and label), then the language switch and the account button on the right. A 1.5px Indigo rule below it. At 720px and less: row 1 has the logo, the language switch, and the account button (icon only; the menu shows the name and the balance); row 2 has the navigation without icons.
- Shop: sticker-sheet grid, 4 columns on desktop, 2 on mobile.
- Work page: image on the left. On the right, a "license slip": title, creator, the seal, the price, the split bar, and the one primary action.
- Review desk (IP owner): one work at a time at large size, the facts beside it, and two buttons: 許可 (primary) and 差し戻し (secondary).
- Footer: the small mark and one line about Kyoka, the license texts, the contract address, the network, and the color bar.
- The color bar is the signature detail of the footer: three 14px squares (Shu red, Indigo, Lemon) and a registration mark (a circle and a cross), all with 1.5px Indigo lines, as on the edge of a print sheet.
- Boot state: the mark at 72px in the center of the page.

```
+--------------------------------------------------------------+
| [可] Kyoka   ショップ  つくる  マイページ      JA EN  (account) |
+--------------------------------------------------------------+
|  . . . . . . . . . . . . . . . . . . . . . . . . . . . . . . |
|  +--------+  +--------+  +--------+  +--------+              |
|  | image  |  | image [証紙]  image |  | image  |              |
|  |        |  |        |  |        |  |        |              |
|  |[5 USDSC]  |[3 USDSC]  |[8 USDSC]  |[5 USDSC]              |
|  +--------+  +--------+  +--------+  +--------+              |
+--------------------------------------------------------------+
| [可] about Kyoka    terms / contract / network     [][][] (+) |
+--------------------------------------------------------------+
```

## The split bar

Each price shows where the money goes. This is a product rule, not decoration.

- One horizontal bar, 12px high, three segments in proportion: creator (Lemon), IP owner (Shu red), Kyoka (Indigo at 25%).
- Below the bar, one line per party with the amount.
- It appears on the work page, in the submit form, and on each row of the earnings pages.

## Voice

- Plain words. Name a thing by what the user does with it: "作品を出す / Submit a work", not "Register asset".
- Do not show the words gas, token, or blockchain in the main flow. Say "会員証 / membership", "許可 / license", "記録 / record". The work page has one section, "オンチェーン記録 / Onchain record", for users who want it.
- A button names its result. The message after it uses the same word: "許可する" then "許可しました".
- An error says what happened and what to do next. It does not apologize.
- An empty state tells the user the next action.

## Accessibility floor

- Text contrast at least 4.5:1. Indigo on Paper, Sheet, and Lemon passes.
- The focus ring shows on each interactive element.
- Each image has alt text from the work title. Each state has a text label in addition to its color.
- The layout works at 360px width with no sideways scroll.
