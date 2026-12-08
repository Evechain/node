import "./globals.css";
import SiteHeader from "./components/site-header";
import SiteFooter from "./components/site-footer";

export const metadata = {
  metadataBase: new URL("https://node.evechain.org"),
  title: { default: "Evechain Node Services", template: "%s | Evechain Node" },
  description: "Deploy and operate an Evechain Beta node using cloud infrastructure you control.",
  icons: { icon: "/evechain-mark.svg" }
};

export default function RootLayout({ children }) {
  return <html lang="en"><body><SiteHeader />{children}<SiteFooter /></body></html>;
}
