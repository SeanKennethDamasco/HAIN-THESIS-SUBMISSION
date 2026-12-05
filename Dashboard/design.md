# Design — HAIN Admin Portal

## Purpose

HAIN is an internal operations workspace for admins and moderators. The interface must make the next operational action obvious before it presents supporting analytics.

## Genre

Modern-minimal, utilitarian, and calm. This is a working tool—not a marketing surface.

## App-page structure

**Workbench.** Each workspace follows: task-oriented page header, priority/action area, supporting evidence, then deeper operational context. Cards are used only when they group a discrete decision or dataset.

## Theme

- Paper: softly tinted HAIN mint; white is reserved for raised work surfaces.
- Ink: deep HAIN green.
- Accent: HAIN green for primary navigation and safe/normal status.
- Attention: amber for review; red for urgent or failed status. Status always pairs colour with text and an icon.
- Radius: 12px for cards, 10px for controls, full radius only for compact status pills.

## Typography

- Existing Montserrat remains the product font to preserve the current brand.
- Section titles: 700 weight, tight tracking, sentence case.
- Data: tabular numbers where comparison matters.
- Labels: sentence case; avoid decorative uppercase labels.

## Spacing and depth

- Four-point spacing scale.
- Page padding adapts from 16px on mobile to 32px on wide screens.
- Borders establish grouping; shadows are limited to a single soft elevation level.

## Motion and interaction

- Motion is reserved for loading, navigation feedback, and direct user actions.
- Controls have a clear focus ring, pressed state, disabled state, and loading state where applicable.
- Respect reduced-motion preferences.

## Shared UX rules

- Put risky or time-sensitive work before overview metrics.
- Every queue count that needs action gets a direct destination.
- Empty states explain what is clear and what to do next.
- Tables may scroll horizontally on small screens; core actions must remain reachable above them.
- Avoid hard-coded “health scores” unless the calculation and threshold are visible.
