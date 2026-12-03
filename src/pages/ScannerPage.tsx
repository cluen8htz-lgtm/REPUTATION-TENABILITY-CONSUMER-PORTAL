import { useState } from "react";
import { Link } from "react-router";
import { PageTitle } from "@/components/PortalComponents";
import { Scanner } from "@/components/scanner/Scanner";

export function ScannerPage() {
  const [message, setMessage] = useState("");
  return <>
    <PageTitle
      eyebrow="DOCUMENT SCANNER"
      title="Scan any paper into Image, PDF, Word or Excel."
      description="Edges are found and pages flattened automatically. Crop, rotate, clean up, read the text, print or download, all in your browser."
    />
    {message && <p className="form-message" role="alert">{message}</p>}
    <section className="scanner-panel">
      <Scanner onError={setMessage} />
    </section>
    <p className="scanner-footnote">
      To file a statement as an exhibit in your billing-error file, scan it from the <Link to="/portal/billing-error">Billing error</Link> page.
      On Android, the <Link to="/app">RT Scanner app</Link> does the same on your phone.
    </p>
  </>;
}
