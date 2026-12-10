import { useState } from "react";
import { downscaleDataUrl, photoFromDataUrl, requestSurveyProposal } from "./assistantClient";
import { MAX_ASSISTANT_PHOTOS, type AssistantPhoto, type SurveyContextRecord } from "./assistantRequest";
import { photoStorageKey } from "./PhotoAttachmentPanel";
import { BrowserPhotoAttachments, type PhotoAttachment } from "./photoAttachments";
import type { SurveyDecision, SurveyOperation, SurveyProposalBatch } from "./surveyProposal";

function describeOperation(operation: SurveyOperation): string {
  if (operation.op === "add-measurement") return `Medida estimada: ${operation.label} = ${operation.value} mm (${operation.context})`;
  if (operation.op === "add-observation") return `Observação: ${operation.text}`;
  return `Pendência: ${operation.description}`;
}

export function AssistantSurveyPanel({
  projectId,
  revisionId,
  context,
  disabledReason,
  onApply,
}: {
  projectId: string;
  revisionId: string;
  context: SurveyContextRecord[];
  disabledReason: string | null;
  /** Applies the accepted items; returns an error message or null on success. */
  onApply: (batch: SurveyProposalBatch, decisions: Record<string, SurveyDecision>, photos: PhotoAttachment[]) => string | null;
}) {
  const [selected, setSelected] = useState<string[]>([]);
  const [note, setNote] = useState("");
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [batch, setBatch] = useState<SurveyProposalBatch | null>(null);
  const [decisions, setDecisions] = useState<Record<string, SurveyDecision>>({});
  const photos = new BrowserPhotoAttachments(window.localStorage, photoStorageKey(projectId, revisionId)).load();

  function toggle(id: string) {
    setSelected(current => current.includes(id)
      ? current.filter(item => item !== id)
      : current.length >= MAX_ASSISTANT_PHOTOS ? current : [...current, id]);
  }

  async function analyse() {
    setMessage(null);
    setBatch(null);
    setBusy(true);
    try {
      const chosen = photos.filter(photo => selected.includes(photo.id));
      const prepared: AssistantPhoto[] = [];
      for (const photo of chosen) {
        const reduced = await downscaleDataUrl(photo.dataUrl).catch(() => photo.dataUrl);
        const payload = photoFromDataUrl(photo.id, reduced);
        if (payload) prepared.push(payload);
      }
      const result = await requestSurveyProposal({
        kind: "survey", projectId, baseRevisionId: revisionId, note: note.trim(),
        photos: prepared, photoConsentConfirmed: consent, context,
      });
      if (result.status === "error") {
        setMessage(result.message);
        return;
      }
      setBatch(result.proposal);
      setDecisions({});
      setMessage("Revise cada item: aceite somente o que estiver correto. Medidas entram como estimadas.");
    } finally {
      setBusy(false);
    }
  }

  function apply() {
    if (!batch) return;
    const used = photos.filter(photo => selected.includes(photo.id));
    const error = onApply(batch, decisions, used);
    if (error) {
      setMessage(error);
      return;
    }
    setBatch(null);
    setDecisions({});
    setSelected([]);
    setNote("");
    setMessage("Itens aceitos registrados numa nova revisão.");
  }

  const allDecided = batch !== null && batch.operations.every(operation => decisions[operation.tempId] !== undefined);

  return <section className="photo-attachments assistant-survey" aria-labelledby="assistant-survey-title">
    <header>
      <div><span className="small-label">ASSISTENTE (CLAUDE)</span><h2 id="assistant-survey-title">Ler fotos do levantamento</h2></div>
      <span>{selected.length}/{MAX_ASSISTANT_PHOTOS} FOTO(S)</span>
    </header>
    <p>O assistente só propõe medidas, observações e pendências. Nada é registrado sem a sua confirmação, e as fotos não ficam guardadas no servidor.</p>
    {disabledReason ? <p role="status">{disabledReason}</p> : photos.length === 0 ? <p>Anexe fotos nesta revisão para usar o assistente.</p> : <>
      <div>{photos.map(photo => <label key={photo.id} className="assistant-photo-choice">
        <input type="checkbox" checked={selected.includes(photo.id)} onChange={() => toggle(photo.id)} disabled={busy} />
        <img src={photo.dataUrl} alt={photo.note || photo.fileName} loading="lazy" width={64} height={64} />
        <small>{photo.note || photo.fileName}</small>
      </label>)}</div>
      <label>Nota para o assistente (opcional)<textarea value={note} onChange={event => setNote(event.target.value)} maxLength={2000} disabled={busy} placeholder="Ex.: parede da pia, trena encostada no rodapé" /></label>
      <label className="assistant-consent">
        <input type="checkbox" checked={consent} onChange={event => setConsent(event.target.checked)} disabled={busy} />
        Cliente autorizou o envio destas fotos para análise por IA.
      </label>
      <button type="button" className="proposal-button" onClick={() => void analyse()} disabled={busy || selected.length === 0 || !consent}>
        {busy ? "Analisando…" : "Analisar fotos"}
      </button>
    </>}
    {message ? <p role="status">{message}</p> : null}
    {batch ? <div className="assistant-proposal">
      <ul>{batch.operations.map(operation => <li key={operation.tempId}>
        <span>{describeOperation(operation)}</span>
        <span>
          <button type="button" aria-pressed={decisions[operation.tempId] === "accept"} onClick={() => setDecisions(current => ({ ...current, [operation.tempId]: "accept" }))}>Aceitar</button>
          <button type="button" aria-pressed={decisions[operation.tempId] === "reject"} onClick={() => setDecisions(current => ({ ...current, [operation.tempId]: "reject" }))}>Rejeitar</button>
        </span>
      </li>)}</ul>
      <small>Proposto por {batch.source.provider} · {batch.source.model}</small>
      <button type="button" className="proposal-button" onClick={apply} disabled={!allDecided}>Registrar itens aceitos</button>
    </div> : null}
  </section>;
}
