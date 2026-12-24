// Shared state for layered dialogs: only the topmost modal reacts to Escape,
// and the page stays scroll-locked until the last open modal closes.
const openStack: symbol[] = []
let savedOverflow: { html: string; body: string } | null = null

export function pushModal(token: symbol): void {
  if (openStack.includes(token)) return
  openStack.push(token)
  if (openStack.length === 1) {
    savedOverflow = {
      html: document.documentElement.style.overflow,
      body: document.body.style.overflow,
    }
    document.documentElement.style.overflow = 'hidden'
    document.body.style.overflow = 'hidden'
  }
}

export function popModal(token: symbol): void {
  const index = openStack.indexOf(token)
  if (index !== -1) openStack.splice(index, 1)
  if (openStack.length === 0 && savedOverflow) {
    document.documentElement.style.overflow = savedOverflow.html
    document.body.style.overflow = savedOverflow.body
    savedOverflow = null
  }
}

export function isTopModal(token: symbol): boolean {
  return openStack[openStack.length - 1] === token
}
