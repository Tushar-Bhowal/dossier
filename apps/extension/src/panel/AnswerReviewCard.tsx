import { useEffect, useState } from 'react';
import type { AnswerReview, AnswerSaveOutcome } from '../types';

export function AnswerReviewCard({ review, outcomes, busy, onSave, onDecline }: { review: AnswerReview; outcomes: AnswerSaveOutcome[]; busy: boolean; onSave: (fields: string[]) => void; onDecline: () => void }) {
  const [selected, setSelected] = useState<Record<string, boolean>>({});
  useEffect(() => {
    setSelected(Object.fromEntries(review.rows.map((row) => [row.fieldId, outcomes.some((outcome) => outcome.fieldId === row.fieldId && outcome.status === 'failed')])));
  }, [review.id, review.rows, outcomes]);
  const fields = review.rows.filter((row) => selected[row.fieldId]).map((row) => row.fieldId);
  return <section className="card stack save-review" aria-labelledby="save-review-title">
    <h2 id="save-review-title">Save answers for future applications?</h2>
    <p>Save selected answers to your Roleground account so matching questions can use your wording next time, without generating a new answer. Review the company, questions and answers below. Saving is optional. Choosing Don't save keeps your filled form as it is and does not add these answers to your saved library. You can edit or delete saved answers later in My profile.</p>
    <div className="review-identity"><strong>{review.context.employerConfirmed ? review.context.employer : 'Company not confirmed'}</strong><p>{review.title} · {review.host}</p><p>{review.scope === 'employer' ? 'Reuse for this confirmed company' : review.scope === 'global' ? 'Explicitly reusable across matching forms' : 'Restricted to this particular form'}{review.context.country ? ` · ${review.context.country}` : ''}{review.context.currency ? ` · ${review.context.currency}` : ''}</p></div>
    <p>Only checked answers will be saved. Empty answers, duplicates, file inputs, consent and security controls are excluded. Contact fields already covered by your profile are excluded.</p>
    {review.rows.map((row) => <label className="review-answer" key={row.fieldId}><span className="check"><input type="checkbox" disabled={busy} checked={!!selected[row.fieldId]} onChange={(event) => setSelected({ ...selected, [row.fieldId]: event.target.checked })} /><strong>{row.question}</strong></span>{row.write.section && <span className="source">{row.write.section}</span>}{row.write.question !== row.question && <span className="source">Confirmed equivalent of “{row.write.question}”. Saving updates that saved answer and keeps its aliases.</span>}<span className="actual-answer">{row.answer}</span><span className="source">Form: {row.write.source?.title} · {row.write.source?.host}</span></label>)}
    <div className="row actions"><button className="primary" disabled={busy || !fields.length} onClick={() => onSave(fields)}>{outcomes.some((outcome) => outcome.status === 'failed') ? 'Retry selected failed answers' : 'Save selected answers'}</button><button disabled={busy} onClick={onDecline}>Don't save</button></div>
    {outcomes.some((outcome) => outcome.status === 'failed') && <p>Retry only failed answers. For a version conflict, read the current form again to review the latest saved-answer version before confirming another update.</p>}
  </section>;
}
