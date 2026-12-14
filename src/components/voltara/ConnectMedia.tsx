import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { ReceiptScanner } from "./ReceiptScanner";
import { ConnectAudio } from "./ConnectAudio";
import { readMedia } from "@/lib/voltara/connect-api";
import type { Envelope, ChatPayload } from "@/lib/voltara/connect-crypto";

export function ConnectMedia({
  row,
  payload,
  cryptoKey,
  local,
}: {
  row: Envelope;
  payload: ChatPayload;
  cryptoKey: CryptoKey;
  local?: Blob | undefined;
}) {
  const photo = payload.media?.kind === "image";
  const [requested, setRequested] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [attachment, setAttachment] = useState<{ url: string; blob: Blob } | null>(null);
  const [error, setError] = useState(false);
  const [open, setOpen] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [scan, setScan] = useState<File | null>(null);
  const { id, household_id, sender_id, recipient_id, has_media } = row;
  const media = payload.media;
  useEffect(() => {
    if (!media || (!photo && !requested)) return;
    let active = true,
      url = "";
    setError(false);
    setAttachment(null);
    const envelope = { id, household_id, sender_id, recipient_id, has_media, ciphertext: "" };
    void readMedia(cryptoKey, envelope, { text: "", media }, local)
      .then((blob) => {
        if (active) {
          url = URL.createObjectURL(blob);
          setAttachment({ url, blob });
        }
      })
      .catch(() => {
        if (active) setError(true);
      });
    return () => {
      active = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [
    photo,
    requested,
    attempt,
    cryptoKey,
    local,
    id,
    household_id,
    sender_id,
    recipient_id,
    has_media,
    media,
  ]);
  if (error)
    return (
      <Button size="sm" variant="outline" onClick={() => setAttempt((n) => n + 1)}>
        Falha ao abrir. Tentar novamente
      </Button>
    );
  if (!photo)
    return attachment ? (
      <ConnectAudio url={attachment.url} autoPlay />
    ) : (
      <Button size="sm" variant="outline" disabled={requested} onClick={() => setRequested(true)}>
        {requested ? "Abrindo áudio…" : "Ouvir áudio"}
      </Button>
    );
  if (!attachment)
    return (
      <span role="status" className="text-xs text-muted-foreground">
        Carregando foto…
      </span>
    );
  return (
    <Dialog
      open={open}
      onOpenChange={(value) => {
        setOpen(value);
        if (!value) {
          setZoom(1);
          setScan(null);
        }
      }}
    >
      <DialogTrigger asChild>
        <button
          type="button"
          aria-label="Ampliar foto compartilhada"
          className="mt-2 block max-w-full cursor-zoom-in rounded-lg focus-visible:outline"
        >
          <img
            src={attachment.url}
            alt="Foto compartilhada"
            className="max-h-64 max-w-full rounded-lg object-contain"
          />
        </button>
      </DialogTrigger>
      <DialogContent
        aria-describedby={undefined}
        className="flex h-[96dvh] w-[96vw] max-w-none flex-col overflow-hidden p-3 sm:p-5"
      >
        <DialogTitle className="pr-8">
          {scan ? "Ler comprovante" : "Foto compartilhada"}
        </DialogTitle>
        {scan ? (
          <>
            <div className="min-h-0 flex-1 overflow-auto">
              <ReceiptScanner initialFile={scan} autoScan />
            </div>
            <Button variant="outline" onClick={() => setScan(null)}>
              Voltar à foto
            </Button>
          </>
        ) : (
          <>
            <div className="min-h-0 flex-1 overflow-auto rounded-lg bg-black/90">
              <div
                className="grid place-items-center"
                style={{ width: zoom * 100 + "%", height: zoom * 100 + "%" }}
              >
                <img
                  src={attachment.url}
                  alt="Foto ampliada"
                  className="h-full w-full min-h-0 min-w-0 object-contain"
                />
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2">
              <Button
                variant="outline"
                aria-label="Diminuir zoom"
                disabled={zoom <= 1}
                onClick={() => setZoom((z) => z - 0.5)}
              >
                −
              </Button>
              <output aria-live="polite">{zoom * 100}%</output>
              <Button
                variant="outline"
                aria-label="Aumentar zoom"
                disabled={zoom >= 4}
                onClick={() => setZoom((z) => z + 0.5)}
              >
                +
              </Button>
              <Button
                variant="outline"
                onClick={() =>
                  setScan(new File([attachment.blob], "foto-connect.jpg", { type: "image/jpeg" }))
                }
              >
                Ler comprovante
              </Button>
              <Button onClick={() => setOpen(false)}>Fechar</Button>
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
