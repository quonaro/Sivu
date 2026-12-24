# 0033. Immediate press-drag book grab on touch

## Context

Books on the shelf were grabbed on touch/pen only after a 380 ms long press
(ADRs 0014 and 0021). Users had to wait before a book would lift, and moving
the finger only grabbed sideways, so pressing and dragging straight down did
not pick the book up at all. On touch, the browser also needs clear ownership
of the gesture: either the page scrolls natively or the app drags the book.

## Options considered

1. **Keep the long-press delay.** Simple and already tested, but the user still
   waits before the book follows the finger.
2. **Grab immediately only on sideways movement.** Removes the wait for shelf
   reordering, but a straight-down drag still scrolls the page instead of
   grabbing the book.
3. **Grab immediately on any movement past the slop, and give spines
   `touch-action: none`.** A press on a book owns the gesture: the first move
   in any direction lifts it without delay. A tap opens the book menu. Page
   scrolling remains available on shelf background, headers and gaps between
   books.

## Decision

Option 3.

- Drop the touch/pen long-press timer (`LONG_PRESS_MS`) from `LibraryView.vue`.
- In `onDragMove`, every pointer type starts dragging on the first move past
  `DRAG_SLOP`, regardless of direction.
- `.book` uses `touch-action: none` again so the browser does not steal a
  vertical drag for native scrolling and cancel pointer events. The non-passive
  `touchmove` guard still blocks browser scrolling only once the book is lifted.
- Holding a finger still on a book does not lift it; tapping opens the book
  menu.

## Consequences

- Pressing and dragging picks a book up immediately in any direction, and it
  can be moved along a shelf or to another shelf without waiting.
- A vertical swipe that starts directly on a book lifts the book instead of
  scrolling the page; scrolling starts from shelf background, headers or book
  gaps.
- Tests in `LibraryView.test.ts` cover the immediate touch grab, a straight
  vertical grab moving a book to another shelf, resting-finger no-lift, the
  disabled shelf horizontal scroll, and the filtered-tab warning on a drag
  attempt.
- The shelf-wood long press is a separate shelf gesture and is unchanged.
