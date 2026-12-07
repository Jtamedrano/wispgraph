// Not `signal.throwIfAborted()`: that throws the caller's reason, which need not be an `AbortError`.
export function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) throw abortError()
}

export function abortError(): DOMException {
  return new DOMException('Layout aborted', 'AbortError')
}
