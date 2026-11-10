import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  buildArtifacts,
  createTokens,
  parseDesignDocument,
  projectColorModes,
  resolveToken,
  runCli,
} from '../../skills/shadcn-design-system/scripts/design-system.mjs';
import { renderDesignDocument } from '../../skills/shadcn-design-system/scripts/lib/design-md.mjs';
import { COLOR_ROLES } from '../../skills/shadcn-design-system/scripts/lib/tokens.mjs';

const tokens = () => createTokens({ brand: '#0f766e', name: 'Lumen' });

function document(body) {
  return parseDesignDocument(body);
}

test('generated DESIGN.md parses and projects light and dark roles', () => {
  const source = tokens();
  const design = buildArtifacts(source)['DESIGN.md'];
  const parsed = document(design);
  assert.deepEqual(parsed.warnings, []);
  assert.equal(parsed.tokens.version, 'alpha');
  assert.equal(parsed.tokens.name, 'Lumen');
  assert.equal(parsed.tokens.colors.primary.startsWith('#'), true);
  assert.equal(parsed.tokens.typography['body-md'].fontSize, '16px');
  assert.equal(parsed.tokens.typography['body-md'].fontWeight, 400);
  assert.equal(parsed.tokens.rounded.md, '8px');
  assert.equal(parsed.tokens.spacing.md, '{spacing.4}');
  assert.equal(parsed.tokens.components['button-primary'].backgroundColor, '{colors.primary}');
  const modes = projectColorModes(parsed.tokens);
  for (const role of COLOR_ROLES) {
    assert.equal(modes.light[role], resolveToken(`{semantic.color.${role}}`, source));
    assert.equal(
      modes.dark[role],
      resolveToken(`{semantic.color.${role}}`, source, { mode: 'dark' }),
    );
  }
});

test('generated DESIGN.md keeps every semantic color and type step', () => {
  const source = tokens();
  source.semantic.color['primary-ink'] = '{primitive.color.brand.900}';
  source.modes.dark.color['primary-ink'] = '{primitive.color.brand.300}';
  source.semantic.color['brand-mark'] = '{primitive.color.brand.500}';
  source.primitive.text['6xl'] = '60px';
  source.primitive.text['7xl'] = '72px';
  source.primitive.spacing.sidebar = '232px';
  const design = buildArtifacts(source)['DESIGN.md'];
  const parsed = document(design);
  assert.deepEqual(parsed.warnings, []);
  for (const role of Object.keys(source.semantic.color)) {
    assert.equal(typeof parsed.tokens.colors[role], 'string');
    assert.equal(typeof parsed.tokens.colors[`${role}-dark`], 'string');
  }
  assert.notEqual(parsed.tokens.colors['primary-ink'], parsed.tokens.colors['primary-ink-dark']);
  for (const step of Object.keys(source.primitive.text))
    assert.equal(parsed.tokens.typography[step].fontSize, source.primitive.text[step]);
  for (const role of ['headline-lg', 'headline-md', 'body-md', 'label-md'])
    assert.equal(typeof parsed.tokens.typography[role].fontSize, 'string');
  assert.equal(parsed.tokens.spacing.sidebar, '232px');
  assert.match(design, /\*\*primary-ink\*\* \(#[0-9a-f]+\): brand text and links/);
  assert.match(
    design,
    /\*\*brand-mark\*\* \(#[0-9a-f]+\): State what this color is for before treating the system as approved\./,
  );
  assert.match(design, /sidebar: 232px/);
  assert.doesNotMatch(design, /不跟随系统|prefers-color-scheme/);
});

test('generated DESIGN.md does not invent product rules', () => {
  const design = buildArtifacts(tokens())['DESIGN.md'];
  assert.doesNotMatch(design, /232px|不跟随系统|prefers-color-scheme/);
  assert.doesNotMatch(design, /State what this color is for/);
  assert.match(design, /A name ending in `-dark` is that color in dark mode/);
});

test('a document can carry extra roles, type, measures, and elevation prose', () => {
  const parsed = document(`---
version: alpha
name: Lumen
colors:
  primary: "#112233"
  primary-ink: "#003d6b"
  sidebar: "#222435"
typography:
  body-md:
    fontFamily: sans-serif
    fontSize: 16px
    fontWeight: 400
    lineHeight: 1.5
  page-title:
    fontFamily: sans-serif
    fontSize: 32px
    fontWeight: 600
    lineHeight: 1.25
  caption:
    fontFamily: sans-serif
    fontSize: 10px
    fontWeight: 400
    lineHeight: 1.5
rounded:
  control: 8px
  card: 12px
  intro: 16px
spacing:
  md: 16px
  sidebar: 232px
  card-padding: 24px
components:
  button-primary:
    backgroundColor: "{colors.primary}"
    textColor: "#ffffff"
    rounded: "{rounded.control}"
    padding: "{spacing.md}"
---

## Overview

A desktop workbench.

## Colors

- **primary** (#112233): the main action.
- **primary-ink** (#003d6b): brand text and links.
- **sidebar** (#222435): the sidebar surface.

## Typography

Page titles use page-title. Captions use caption.

## Layout

The sidebar uses the sidebar spacing token. Wide windows keep it beside the content.

## Elevation & Depth

- **sm:** 0 1px 3px rgb(0 0 0 / 0.2)

Dialogs use the highest shadow. Layers run from dropdown 10 to toast 60.

## Shapes

Controls use the control step. Cards use the card step.

## Components

- **Buttons:** primary is the one main action.

## Do's and Don'ts

- Do change a token before changing this file.
- Don't insert a ramp stop between existing stops.
`);
  assert.deepEqual(parsed.warnings, []);
  assert.equal(parsed.tokens.colors['primary-ink'], '#003d6b');
  assert.equal(parsed.tokens.colors.sidebar, '#222435');
  assert.equal(parsed.tokens.typography['page-title'].fontSize, '32px');
  assert.equal(parsed.tokens.typography.caption.fontSize, '10px');
  assert.equal(parsed.tokens.spacing.sidebar, '232px');
  assert.equal(parsed.tokens.rounded.card, '12px');
});

test('shadow and layer scales are rejected as top-level tokens', () => {
  assert.throws(
    () =>
      document(`---
name: Lumen
colors:
  primary: "#000000"
shadows:
  sm: "0 1px 2px"
---
## Overview

Calm.
`),
    /unknown top-level key shadows/,
  );
  assert.throws(
    () =>
      document(`---
name: Lumen
colors:
  primary: "#000000"
z:
  modal: 40
---
## Overview

Calm.
`),
    /unknown top-level key z/,
  );
});

test('an unknown section between known sections stays in place', () => {
  const parsed = document(`---
name: Lumen
colors:
  primary: "#112233"
typography:
  body-md:
    fontFamily: sans-serif
    fontSize: 16px
    fontWeight: 400
spacing:
  md: 16px
rounded:
  md: 8px
components:
  button-primary:
    backgroundColor: "{colors.primary}"
    textColor: "#ffffff"
---

## Overview

Calm.

## Colors

- **primary** (#112233): the main action.

## Notes

Keep the sidebar dark in the light theme.

## Typography

Body is 16px.

## Layout

One column.

## Elevation & Depth

Separate surfaces with a border.

## Shapes

Use the md step.

## Components

Primary is the main action.

## Do's and Don'ts

- Do keep one main action.
`);
  assert.deepEqual(parsed.warnings, []);
  assert.deepEqual(
    parsed.sections.map((section) => section.heading),
    [
      'Overview',
      'Colors',
      'Notes',
      'Typography',
      'Layout',
      'Elevation & Depth',
      'Shapes',
      'Components',
      "Do's and Don'ts",
    ],
  );
  assert.deepEqual(
    parsed.sections.filter((section) => section.key).map((section) => section.key),
    ['overview', 'colors', 'typography', 'layout', 'elevation', 'shapes', 'components', 'dos'],
  );
});

test('a token file without shadows says surfaces carry the depth', () => {
  const source = tokens();
  source.primitive.shadow = {};
  const design = renderDesignDocument(source);
  assert.match(design, /No shadow scale is defined/);
  assert.match(design, /Separate surfaces with surface color or a border/);
  assert.equal(document(design).warnings.length, 0);
});

test('a recorded description replaces the undecided overview', () => {
  const source = tokens();
  source.meta.description = 'A calm clinical scheduler.';
  const design = buildArtifacts(source)['DESIGN.md'];
  assert.match(design, /description: "A calm clinical scheduler\."/);
  assert.match(design, /A calm clinical scheduler\./);
  assert.doesNotMatch(design, /not yet decided/);
  assert.equal(document(design).warnings.length, 0);
});

test('duplicate tokens, duplicate sections, and reversed sections fail', () => {
  assert.throws(
    () =>
      document(`---
name: Lumen
colors:
  primary: "#000000"
  primary: "#111111"
---
## Overview

Calm.
`),
    /duplicate key colors\.primary/,
  );
  assert.throws(
    () =>
      document(
        `---
name: Lumen
colors:
  primary: "#000000"
---
## Colors

Ink.

` + '```yaml\ncolors:\n  secondary: "#111111"\n```\n',
      ),
    /duplicate top-level key colors/,
  );
  assert.throws(
    () =>
      document(`---
name: Lumen
colors:
  primary: "#000000"
---
## Colors

Ink.

## Colors

Again.
`),
    /duplicate section Colors/,
  );
  assert.throws(
    () =>
      document(`---
name: Lumen
colors:
  primary: "#000000"
---
## Shapes

Sharp.

## Colors

Ink.
`),
    /sections out of order: Shapes before Colors/,
  );
});

test('omitted sections clear warnings and unknown sections remain', () => {
  const omitted = document(`---
version: alpha
name: Lumen
omitted:
  - spacing
  - typography
  - elevation
  - rounded
  - components
  - "Do's and Don'ts"
colors:
  primary: "#112233"
  accent: "oklch(62% 0.18 250)"
---

## Overview

A calm scheduling tool.

## Colors

- **Primary** (#112233): the main action.
`);
  assert.deepEqual(omitted.warnings, []);
  assert.equal(omitted.tokens.colors.accent, 'oklch(62% 0.18 250)');

  const reasoned = document(`---
name: Lumen
omitted:
  - spacing
  - section: rounded
    reason: "No rounded corners"
  - typography
  - elevation
  - components
  - "Do's and Don'ts"
colors:
  primary: "#112233"
---

## Overview

Calm.

## Colors

- **Primary** (#112233): the main action.
`);
  assert.deepEqual(reasoned.warnings, []);
  assert.deepEqual(reasoned.tokens.omitted[1], {
    section: 'rounded',
    reason: 'No rounded corners',
  });

  const missing = document(`---
name: Lumen
colors:
  primary: rebeccapurple
---

## Overview

Calm.

## Colors

- **Primary** (rebeccapurple): the main action.
`);
  assert.deepEqual(missing.warnings, [
    'missing section typography',
    'missing section layout',
    'missing section elevation',
    'missing section shapes',
    'missing section components',
    'missing section dos',
  ]);

  const extra = document(`---
name: Lumen
omitted:
  - colors
  - typography
  - spacing
  - elevation
  - rounded
  - components
  - "Do's and Don'ts"
---

## Overview

Calm.

## Iconography

Use one icon family.
`);
  assert.deepEqual(extra.warnings, []);
  assert.equal(
    extra.sections.some((section) => section.heading === 'Iconography'),
    true,
  );
});

test('alias colors that disagree with the role they name are rejected', () => {
  const parsed = document(`---
name: Lumen
colors:
  primary: "#112233"
  background: "#000000"
  surface: "#ffffff"
---

## Overview

Calm.
`);
  assert.throws(
    () => projectColorModes(parsed.tokens),
    /colors\.surface: conflicts with background/,
  );
});

test('validate accepts a generated DESIGN.md', async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'shadcn-design-system-md-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const out = path.join(root, 'system');
  let init = '';
  assert.equal(
    await runCli(['init', '--brand', '#0f766e', '--name', 'Lumen', '--out', out], {
      stdout: (value) => {
        init += value;
      },
    }),
    0,
    init,
  );
  let report = '';
  assert.equal(
    await runCli(['validate', path.join(out, 'DESIGN.md')], {
      stdout: (value) => {
        report += value;
      },
    }),
    0,
    report,
  );
  const parsed = JSON.parse(report);
  assert.equal(parsed.valid, true);
  assert.deepEqual(parsed.warnings, []);
  assert.deepEqual(parsed.sections, [
    'overview',
    'colors',
    'typography',
    'layout',
    'elevation',
    'shapes',
    'components',
    'dos',
  ]);
});
