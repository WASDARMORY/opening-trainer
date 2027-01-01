import { useEffect, useRef, type ReactNode } from 'react'
import { useLayer } from './back'
import { IconButton } from './Icon'

/** Options that slide up from the bottom on a phone, or open in the middle of a larger screen. */
export function Sheet({ title, close, children }: { title: string; close: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  const layer = useLayer(close)
  useEffect(() => {
    const dialog = ref.current!
    layer.enter()
    dialog.showModal()
    return () => dialog.close()
    // Once, when it opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  return (
    <dialog ref={ref} className="sheet" aria-label={title} onCancel={(e) => { e.preventDefault(); layer.leave() }}
      onClick={(e) => e.target === ref.current && layer.leave()}>
      <div className="sheet-body">
        <header><h2>{title}</h2><IconButton icon="close" label="Close" onClick={layer.leave} /></header>
        {children}
      </div>
    </dialog>
  )
}
