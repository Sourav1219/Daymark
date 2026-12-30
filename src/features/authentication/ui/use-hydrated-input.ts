"use client"

import { useCallback, useState } from "react"

/** Keep browser input entered into the server-rendered field before React attaches. */
export function useHydratedInput(initialValue = "") {
  const [value, setValue] = useState(initialValue)
  const inputRef = useCallback((input: HTMLInputElement | null) => {
    if (input) setValue(input.value)
  }, [])

  return [value, setValue, inputRef] as const
}
