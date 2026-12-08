import { useState } from 'react'
import type { ClaudeAuth } from '@shared/types'
import { CheckIcon, KeyIcon, SparkIcon, UserIcon } from './icons'

/** Opens Settings → Prism account in the current tab. */
export async function openPrismAccount(): Promise<void> {
  window.prism.tabs.navigate((await window.prism.tabs.state()).activeId, 'prism://settings/account')
}

/**
 * How Prism reaches Claude: a Prism account (Prism AI credits), or the user's own Anthropic API
 * key; development builds also offer a Claude account sign-in. Once connected it collapses to one
 * line; the other way stays one click away.
 */
export function ClaudeAccess({ auth }: { auth: ClaudeAuth }) {
  const { claude } = window.prism
  const [key, setKey] = useState('')
  const [error, setError] = useState<string>()
  const [saving, setSaving] = useState(false)
  const [showKeyForm, setShowKeyForm] = useState(false)

  const save = async (): Promise<void> => {
    setSaving(true)
    const result = await claude.setApiKey(key)
    setSaving(false)
    setError(result.error)
    if (!result.error) {
      setKey('')
      setShowKeyForm(false)
    }
  }

  const keyForm = (
    <form
      className="row tight"
      onSubmit={(e) => {
        e.preventDefault()
        void save()
      }}
    >
      <input
        type="password"
        autoComplete="off"
        spellCheck={false}
        placeholder="sk-ant-…"
        value={key}
        aria-label="Anthropic API key"
        onChange={(e) => {
          setKey(e.target.value)
          setError(undefined)
        }}
      />
      <button className="primary small" type="submit" disabled={!key.trim() || saving}>
        {saving ? 'Saving…' : 'Save key'}
      </button>
    </form>
  )

  if (auth.loggedIn) {
    return (
      <div className="claude-access connected">
        <div className="access-line">
          <span className="access-ok" aria-hidden="true">
            <CheckIcon size={15} />
          </span>
          <div className="access-text">
            <strong>{auth.apiKeyHint ? `Using your API key ${auth.apiKeyHint}` : auth.prism ? 'Connected with your Prism account' : 'Connected with your Claude account'}</strong>
            <small>
              {auth.apiKeyHint
                ? 'Pay as you go: usage is billed to your Anthropic account.'
                : auth.prism
                  ? "Answers use your plan's Prism AI credits."
                  : `Answers use your plan${auth.method && auth.method !== 'none' ? ` (${auth.method})` : ''}.`}
            </small>
          </div>
          {auth.apiKeyHint ? (
            <button className="ghost small" onClick={() => void claude.clearApiKey()}>
              Remove key
            </button>
          ) : (
            <button className="ghost small" onClick={() => setShowKeyForm((s) => !s)} aria-expanded={showKeyForm}>
              Use an API key instead
            </button>
          )}
        </div>
        {showKeyForm && !auth.apiKeyHint && (
          <div className="access-key-form">
            <p className="muted small-text">The key is encrypted on this computer and used instead of your {auth.prism ? 'Prism credits' : 'Claude sign-in'}.</p>
            {keyForm}
            {error && <p className="error">{error}</p>}
          </div>
        )}
      </div>
    )
  }

  return (
    <div className="claude-access">
      <div className="row">
        <span className={`pill ${auth.signingIn ? 'ok' : 'off'}`}>
          {auth.loggedIn === null ? 'Checking…' : auth.signingIn ? 'Waiting for sign-in…' : 'Not connected'}
        </span>
        <button className="link-button" onClick={() => void claude.authStatus()}>
          Check again
        </button>
      </div>
      <div className="access-options">
        {auth.prismAvailable && (
          <div className="access-option">
            <h3>
              <UserIcon size={15} /> Prism account
            </h3>
            <p className="muted">Every plan includes monthly AI credits, the Free plan too. Upgrade or buy credits when you need more.</p>
            <button className="primary small" onClick={() => void openPrismAccount()}>
              Sign in or create an account
            </button>
          </div>
        )}
        {auth.claudeLogin && (
          <div className="access-option">
            <h3>
              <SparkIcon size={15} /> Claude account
            </h3>
            <p className="muted">
              For Pro or Max plans. A terminal window opens: sign in with your Claude account in the browser, then close the window. Prism never
              sees your password.
            </p>
            <button className={auth.prismAvailable ? 'small' : 'primary small'} onClick={() => void claude.signIn()}>
              Sign in to Claude
            </button>
          </div>
        )}
        <div className="access-option">
          <h3>
            <KeyIcon size={15} /> Anthropic API key
          </h3>
          <p className="muted">Pay only for what you use. Create a key at console.anthropic.com; it's encrypted on this computer.</p>
          {keyForm}
          {error && <p className="error">{error}</p>}
        </div>
      </div>
    </div>
  )
}
