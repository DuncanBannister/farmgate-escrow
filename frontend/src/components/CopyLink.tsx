// A link to hand to the next person, with a button that copies it.
import { useState } from "react";

export function CopyLink(props: { url: string; label: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(props.url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      // Clipboard blocked: the text is selected for copying by hand instead.
      document.getElementById(id(props.label))?.focus();
    }
  };
  return (
    <div className="share">
      <label htmlFor={id(props.label)} className="sr-only">
        {props.label}
      </label>
      <input id={id(props.label)} readOnly value={props.url} onFocus={(e) => e.currentTarget.select()} />
      <button onClick={copy} aria-live="polite">
        {copied ? "Copied" : "Copy link"}
      </button>
    </div>
  );
}

const id = (label: string) => `copy-${label.toLowerCase().replace(/[^a-z]+/g, "-")}`;
