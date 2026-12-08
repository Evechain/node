import Link from "next/link";

export default function SiteFooter() {
  return <footer className="site-footer"><div className="footer-inner">
    <div className="footer-top">
      <Link href="/" className="footer-brand"><img src="/evechain-mark.svg" width="27" height="27" alt="" /><strong>EVECHAIN</strong></Link>
      <p>Independent infrastructure. A shared network.</p>
      <nav aria-label="Footer navigation">
        <Link href="/deploy">Deploy</Link><Link href="/guide">Guide</Link><Link href="/status">Status</Link><Link href="/console.html">Operator console</Link>
      </nav>
    </div>
    <small>Beta network · Node services</small>
  </div></footer>;
}
