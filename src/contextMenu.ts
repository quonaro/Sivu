// Disables the browser's native context menu everywhere in the app.
// Capture phase ensures no element-level handler can let it through.
export function disableContextMenu(target: Document | HTMLElement = document): () => void {
  const handler = (event: Event) => {
    event.preventDefault()
  }
  target.addEventListener('contextmenu', handler, { capture: true })
  return () => target.removeEventListener('contextmenu', handler, { capture: true })
}
