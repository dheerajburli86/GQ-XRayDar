// The camera button of XRD Chat (owner, 31 Dec 2026). On a phone it opens the phone's own camera; on a computer it opens the webcam in a small window:
// take, look at it, use it or take it again. The picture goes into the message box like any other file: nothing is sent until Send is pressed.
import { useEffect, useRef, useState } from "react";
import { Modal } from "./Share.jsx";
import { Ic } from "./Ic.jsx";
import { smaller } from "../chat/wx.jsx";

const onPhone = () => window.matchMedia("(pointer: coarse)").matches;
const REASON = { NotAllowedError: "The camera is blocked for this site. Click the camera or lock icon beside the address, allow the camera and try again.", NotFoundError: "No camera was found on this computer.", NotReadableError: "The camera is being used by another program. Close it and try again." };
const stamp = () => { const d = new Date(), p = (n) => String(n).padStart(2, "0"); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}.${p(d.getMinutes())}.${p(d.getSeconds())}`; };

function Webcam({ onFile, onClose }) {
  const video = useRef(null), stream = useRef(null);
  const [live, setLive] = useState(false), [error, setError] = useState(null), [shot, setShot] = useState(null);
  useEffect(() => {
    let on = true;
    const start = async () => {
      if (!navigator.mediaDevices?.getUserMedia) throw new Error("This browser cannot use the camera. Attach a picture with the clip instead.");
      const s = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 1920 }, height: { ideal: 1080 } } });
      if (!on) { s.getTracks().forEach((t) => t.stop()); return; } // closed while the browser was still asking
      stream.current = s; if (video.current) video.current.srcObject = s;
    };
    start().catch((e) => { if (on) setError(REASON[e.name] || e.message); });
    return () => { on = false; stream.current?.getTracks().forEach((t) => t.stop()); };
  }, []);
  useEffect(() => () => { if (shot) URL.revokeObjectURL(shot.url); }, [shot]);
  const take = () => {
    const v = video.current, c = document.createElement("canvas"); c.width = v.videoWidth; c.height = v.videoHeight; c.getContext("2d").drawImage(v, 0, 0);
    c.toBlob((b) => { if (b) setShot({ file: new File([b], `Photo ${stamp()}.jpg`, { type: "image/jpeg" }), url: URL.createObjectURL(b) }); }, "image/jpeg", 0.9);
  };
  return (
    <Modal title="Take a photo" onClose={onClose} width={640}>
      {error ? <div className="note warn">{error}</div> : <div className="cam-view">
        <video ref={video} autoPlay playsInline muted onLoadedData={() => setLive(true)} style={{ display: shot ? "none" : undefined }} />
        {shot && <img src={shot.url} alt="The photo you took" />}
      </div>}
      <div className="row" style={{ justifyContent: "flex-end", gap: 8 }}>
        {error ? <button type="button" className="btn" onClick={onClose}>Close</button>
          : shot ? <><button type="button" className="btn" onClick={() => setShot(null)}>Take again</button><button type="button" className="btn primary" onClick={() => { onFile(shot.file); onClose(); }}>Use this photo</button></>
            : <button type="button" className="btn primary" disabled={!live} onClick={take}>{live ? "Take photo" : "Starting the camera…"}</button>}
      </div>
    </Modal>
  );
}

export function TakePhoto({ onFiles }) {
  const input = useRef(null), [open, setOpen] = useState(false);
  return <>
    <button type="button" className="wa-icon" title="Take a photo" aria-label="Take a photo" onClick={() => (onPhone() ? input.current.click() : setOpen(true))}><Ic n="camera" /></button>
    <input ref={input} type="file" accept="image/*" capture="environment" hidden onChange={async (e) => { const l = [...e.target.files]; e.target.value = ""; if (l.length) onFiles(await Promise.all(l.map(smaller))); }} />
    {open && <Webcam onFile={(f) => onFiles([f])} onClose={() => setOpen(false)} />}
  </>;
}
