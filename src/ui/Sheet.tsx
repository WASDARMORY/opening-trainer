import { useEffect, useRef, type ReactNode } from 'react'
import { IconButton } from './Icon'

/** Options that slide up from the bottom on a phone, or open in the middle of a larger screen. */
export function Sheet({ title, close, children }: { title: string; close: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    return () => dialog.close()
  }, [])
  return (
    <dialog ref={ref} className="sheet" aria-label={title} onCancel={close}
      onClick={(e) => e.target === ref.current && close()}>
      <div className="sheet-body">
        <header><h2>{title}</h2><IconButton icon="close" label="Close" onClick={close} /></header>
        {children}
      </div>
    </dialog>
  )
}
