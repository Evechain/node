import "./globals.css";
import SiteHeader from "./components/site-header";
import SiteFooter from "./components/site-footer";

export const metadata = {
  metadataBase: new URL("https://node.evechain.org"),
  title: { default: "Evechain Node Services", template: "%s | Evechain Node" },
  description: "Join the Evechain network with cloud infrastructure you control. Explore provider options, deployment readiness and node operations.",
  icons: { icon: "/evechain-mark.svg" }
};

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-slate-50 font-sans text-slate-950 antialiased">
        <a href="#main-content" className="sr-only z-50 rounded-xl bg-white px-4 py-3 text-sm font-semibold text-slate-950 shadow-xl focus:not-sr-only focus:fixed focus:left-4 focus:top-4">Skip to content</a>
        <SiteHeader />
        {children}
        <SiteFooter />
      </body>
    </html>
  );
}
