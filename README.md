<img width="1921" height="1081" alt="Plan de travail 2 copie" src="https://github.com/user-attachments/assets/d2611aea-b3fe-4f5f-a7ea-3cf512934f11" />
<br>
<i>Discover Fontastik! — an Adobe Illustrator extension that turns your vector paths into ready-to-use OpenType (.otf) fonts, whether you are starting from a blank canvas or customizing an existing typeface.<i>

Built around a clean Dark Bento interface that blends naturally into Illustrator's workspace, Fontastik! removes the technical friction from type design: draw your letters, drag them onto the grid, fine-tune their visual balance, and export your font in just a few clicks.

<b>Key Features<b>
Direct Drag & Drop from Illustrator: select any vectorized path on your artboard (or an .svg file) and drop it straight onto the matching character slot in the grid, with automatic winding-order handling for inner counters (O, A, e, B, etc.).

Create from Scratch or Remix Existing Fonts: start a blank font in one click or import an existing .otf / .ttf file to replace specific glyphs and inject your own custom characters.
Full Visual Glyph Library: browse glyphs at a shared typographic scale with quick category filters (Modified, A–Z, a–z, 0–9, Accents, Symbols), character or Unicode search (U+XXXX), zoom controls, and a Full Grid view.
Intuitive Sizing & Batch Editing (Shift + Click): resize letters directly with the mouse, snap them in one click to cap height (H), x-height (x), or the baseline, and dial in left/right margins via slider or numeric input—on a single glyph or across a multi-letter selection.
Live Type Preview: test letter rhythm and spacing right away in an editable preview area updated in real time.

<i>Optional Style Variants on Export (Light, Bold, Italic): export your base .otf file on its own, or check the extra weights and postures you want to automatically generate a named subfolder containing your multi-style family.<i>

——————————————————————————————————————————————————————————————————————————————————————————————————————————————————————————————————————————————————————————————————————————————————————————————————————————————————————————————————————————————————————————————————————————————————————————————————————————————————————————

<b>How It Works<b>
Create or import a font from the top bar and name your typeface.

• Drag your vector paths straight from the Illustrator artboard onto their corresponding slots in the glyph library.
• Adjust size and margins on individual letters (or in batches using Shift + Click) while checking the result in the Live Preview.
• Export to .OTF, choosing either the base font alone or a family folder bundled with Light, Bold, and Italic variants.

<b>Tech Stack & Compatibility<b>

Environment: Adobe CEP panel (CSXS 9+) paired with ExtendScript for native cubic Bézier extraction from Illustrator (generally compatible with Adobe Illustrator CC 2019 through recent releases on macOS and Windows).
OpenType Engine: CFF compilation powered by opentype.js, extended with binary SFNT table patching (head, OS/2, post, hhea) for reliable style detection and automatic fallback glyphs for characters not yet drawn.

<i>Quick Setup: includes one-click install and uninstall scripts for both macOS (.command) and Windows (.bat).<i>
