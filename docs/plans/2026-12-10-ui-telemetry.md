# HUD restyle: Tactical Telemetry

The owner found the M7 HUD "vibecoded" (rounded translucent cards, blue focus glow, pills, Unicode pictograms, one
system monospace for everything). The new direction treats the HUD as the instrument panel of a ground station: an
off-black substrate split by 1px rules, monospace telemetry in uppercase micro-type, one signal-orange accent for
what is *on*, *selected* or *needs attention*, and nothing over the 3D view that is not data.

Scope: everything but the canvas (header, menus, display toggles, tree, inspector, palette, time bar, toast, help,
error overlays, loading badge, hover ring, CSS2D labels, touch buttons). Behaviour, aria, layout rules (grid,
safe-area insets, narrow collapse) and the per-frame contract (React does nothing per frame) do not change.

## Tokens (CSS custom properties on `:root`, `src/styles.css`)

| Token | Value | Use |
| --- | --- | --- |
| `--sub` | `rgb(11 12 14 / 0.88)` + `blur(8px)` | panel substrate (`#0B0C0E`, never `#000`) |
| `--sub-solid` | `#0B0C0E` | page background, option lists |
| `--sunk` | `#08090A` | inputs (recessed) |
| `--raise` | `#17191D` | hover fill |
| `--line` | `#2A2D33` | every border and divider |
| `--line-2` | `#3D4149` | hover borders, kbd caps, tick marks |
| `--fg` | `#E4E5E7` | primary text (neutral phosphor) |
| `--fg-2` | `#A2A6AD` | secondary text |
| `--fg-3` | `#80858D` | micro-labels (4.9:1 on the substrate, AA) |
| `--accent` | `#E5703A` | hsl(19 76% 56%): on, selected, focus, thumbs, warnings (6.4:1) |
| `--accent-dim` | `rgb(229 112 58 / 0.14)` | selected row fill |
| `--danger` | `#D25A4E` | delete, errors only (5.0:1) |

Body colour dots are data and keep their colours (stars get a 1px ring instead of a glow).

## Type

- **JetBrains Mono Variable** (`@fontsource-variable/jetbrains-mono`): every label, value and control. Tall
  x-height and an unambiguous 0/O/1/l at 10–12 px; monospace digits are tabular by construction (still
  `font-variant-numeric: tabular-nums` everywhere); it has the Greek of ω, ν.
- **Archivo Variable**, width axis (`@fontsource-variable/archivo/wdth.css`), at `font-stretch: 125%`, weight 650:
  only the wordmark, the inspector's body name and dialog titles. The expanded grotesk reads like an equipment
  placard, a deliberate contrast with the narrow mono data, and keeps headings few and quiet.

Scale (px): 10 micro-label (uppercase, 0.12em) · 11 controls (uppercase, 0.08em) · 12 data/body · 14 placard
(Archivo expanded, uppercase, 0.04em). Line height 1.35 for data.

## Space, borders, states

- 4px grid: 4 / 8 / 12 / 16. Panel padding 12px; rows 4px vertical.
- 1px `--line` borders, 90° corners everywhere (`border-radius: 0`, except the body dots and the hover ring,
  which are circles because they stand for spheres). No drop shadows, no glows; labels keep a tight dark halo for
  legibility over the sky.
- Panels: substrate + 1px border. Inside, sections are divided by 1px rules, never boxed. A faint 3px scanline
  texture (1.2% white) on panels only; the 3D view stays clean.
- Framing devices: bracketed section labels (`[ BODIES ] 10`), bordered `<kbd>` caps, decade tick marks under the
  warp slider, crosshair corner marks on the inspector, a crosshair glyph for the locked body.
- Toggles are a switch bank: one strip, 1px dividers, each switch a square LED (off: hollow `--line-2`; on: filled
  `--accent`) + uppercase label + key cap; cycling toggles show their value.
- Hover: `--raise` fill, `--line-2` border. Active (`:active`): `translateY(1px)`. Focus: 1px `--accent` outline,
  offset 1px. Disabled: 40% opacity. Selected: `--accent-dim` fill + 2px accent inset bar on the left.
- Icons: inline SVG primitives (`src/ui/icons.tsx`), 16px box, 1.5px stroke, square caps; no emoji or Unicode
  pictograms in controls.
- Loading: an uppercase status line with an indeterminate 1px bar (transform only, still under reduced motion).
  Errors: substrate panel, 2px `--danger` top rule, bracketed title, plain-language fix.
- Motion: transform and opacity only, 120–200 ms; `prefers-reduced-motion` drops it.
- Touch (`hover: none, pointer: coarse`): every target ≥ 44px; key caps hidden.

## Scene overlays

- Hover ring: 1px `--fg` circle at 85% with four 4px crosshair ticks outside it (N/E/S/W).
- Labels: JetBrains Mono 10.5px uppercase, 0.08em tracking, a 1px leader rule on the left; hover in accent.
  `SceneView`'s label box estimate follows the new metrics.
