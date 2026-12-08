import { useState } from 'react'
import type { ApprovalRequest } from '@shared/types'

const SCOPE_LABEL: Record<ApprovalRequest['source'], string> = {
  dock: 'Allow for this chat',
  run: 'Allow for this run',
  external: 'Allow until Prism restarts'
}

export function ApprovalModal({ request, queued }: { request: ApprovalRequest; queued: number }) {
  const [showInput, setShowInput] = useState(false)
  const respond = (d: 'deny' | 'once' | 'scope') => () => void window.prism.approvals.respond(request.id, d)
  return (
    <div className="modal-backdrop">
      <div className="modal" role="alertdialog" aria-labelledby="approval-title">
        <p className="muted small-text">{request.requester} wants to:</p>
        <h2 id="approval-title">{request.summary}</h2>
        {request.preview && <pre className="details approval-preview">{request.preview}</pre>}
        <button className="link-button" onClick={() => setShowInput((s) => !s)}>
          {showInput ? 'Hide details' : 'Show details'}
        </button>
        {showInput && <pre className="details">{JSON.stringify(request.input, null, 2)}</pre>}
        <p className="muted small-text">
          {request.onceOnly
            ? 'Check it carefully: this can’t be undone. Prism asks every time.'
            : 'Only allow actions you expect. Web pages can contain text that tries to steer Claude.'}
        </p>
        <div className="modal-actions">
          <button className="ghost" onClick={respond('deny')}>
            Deny
          </button>
          <span className="spacer" />
          {!request.onceOnly && (
            <button className="ghost" onClick={respond('scope')}>
              {SCOPE_LABEL[request.source]}
            </button>
          )}
          <button className="primary" autoFocus onClick={respond('once')}>
            Allow once
          </button>
        </div>
        {queued > 0 && <p className="muted small-text">{queued} more waiting</p>}
      </div>
    </div>
  )
}
