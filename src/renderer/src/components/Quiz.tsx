import { useState } from 'react'
import type { Quiz as QuizData } from '@shared/types'
import { CheckIcon, CloseIcon } from './icons'

/** A multiple-choice quiz from Learning mode. Answers are checked here; the score can go back to Claude. */
export function Quiz({ quiz, onDone }: { quiz: QuizData; onDone?: (summary: string) => void }) {
  const [picked, setPicked] = useState<(number | null)[]>(() => quiz.questions.map(() => null))
  const [checked, setChecked] = useState(false)
  const [sent, setSent] = useState(false)
  const score = quiz.questions.filter((q, i) => picked[i] === q.answer).length
  const all = picked.every((p) => p !== null)

  const summary = (): string =>
    `My answers to the quiz "${quiz.title}": ${score} of ${quiz.questions.length} right.\n` +
    quiz.questions
      .map((q, i) => {
        const mine = picked[i] === null ? '(skipped)' : q.choices[picked[i]!]
        return `${i + 1}. ${q.q} I answered "${mine}"${picked[i] === q.answer ? ' (right)' : `; the answer is "${q.choices[q.answer]}"`}.`
      })
      .join('\n')

  return (
    <section className="quiz" aria-label={`Quiz: ${quiz.title}`}>
      <h4>{quiz.title}</h4>
      <ol>
        {quiz.questions.map((q, qi) => (
          <li key={qi}>
            <p className="quiz-q">{q.q}</p>
            <div className="quiz-choices" role="radiogroup" aria-label={q.q}>
              {q.choices.map((c, ci) => {
                const state = !checked
                  ? picked[qi] === ci
                    ? ' picked'
                    : ''
                  : ci === q.answer
                    ? ' right'
                    : picked[qi] === ci
                      ? ' wrong'
                      : ''
                return (
                  <button
                    key={ci}
                    role="radio"
                    aria-checked={picked[qi] === ci}
                    className={`quiz-choice${state}`}
                    disabled={checked}
                    onClick={() => setPicked((p) => p.map((v, i) => (i === qi ? ci : v)))}
                  >
                    <span className="quiz-letter">{String.fromCharCode(65 + ci)}</span>
                    <span>{c}</span>
                    {checked && ci === q.answer && <CheckIcon size={14} />}
                    {checked && picked[qi] === ci && ci !== q.answer && <CloseIcon size={13} />}
                  </button>
                )
              })}
            </div>
            {checked && q.explain && <p className="quiz-explain">{q.explain}</p>}
          </li>
        ))}
      </ol>
      <div className="quiz-foot">
        {!checked ? (
          <button className="primary small" disabled={!all} onClick={() => setChecked(true)}>
            Check answers
          </button>
        ) : (
          <>
            <strong className="quiz-score">
              {score} of {quiz.questions.length} right
            </strong>
            {onDone && (
              <button
                className="ghost small"
                disabled={sent}
                onClick={() => {
                  setSent(true)
                  onDone(summary())
                }}
              >
                {sent ? 'Sent to Claude' : 'Go over my answers'}
              </button>
            )}
          </>
        )}
        {!all && !checked && (
          <span className="muted small-text">
            {picked.filter((p) => p !== null).length} of {quiz.questions.length} answered
          </span>
        )}
      </div>
    </section>
  )
}
