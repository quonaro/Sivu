import { reactive } from 'vue'

export interface PromptState {
  open: boolean
  title: string
  value: string
  placeholder: string
  onConfirm: (value: string) => void
}

/** Shared state for the single-value PromptDialog controlled by a view. */
export function usePrompt() {
  const prompt = reactive<PromptState>({
    open: false,
    title: '',
    value: '',
    placeholder: '',
    onConfirm: () => {},
  })

  function ask(
    title: string,
    value: string,
    placeholder: string,
    onConfirm: (value: string) => void,
  ): void {
    prompt.title = title
    prompt.value = value
    prompt.placeholder = placeholder
    prompt.onConfirm = onConfirm
    prompt.open = true
  }

  return { prompt, ask }
}
