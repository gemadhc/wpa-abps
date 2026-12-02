import './globals.css';
import { SessionProvider, useSession } from '@/helpers/session';
import OnlineChecker from "../components/OnlineChecker";
import Footer from "../components/Footer"
import Header from "../components/Header"
import {DateProvider, useDate} from "@/contexts/DateContext"
import { ViewProvider } from '@/contexts/ViewContext';
import SyncManager from "../components/SyncManager";
import UpdatePrompt from "../components/UpdatePrompt";


function LayoutContent({ children }) {

  return (
    <div className="flex flex-col">
      {/* HEADER */}
      <Header />
      {/* MAIN */}
      <main className="mt-0 bg-slate-900  overflow-y-clipped no-scrollbar max-h-50">
        {children}
      </main>

      {/* FOOTER */}
        <footer>
          <Footer />
        </footer>
      
    </div>
  );
}

/* ROOT LAYOUT ----------------------------------------------------------- */

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <head>
        <link rel="stylesheet" href="https://use.typekit.net/esh7blp.css" />
        <link rel="stylesheet" href="https://use.typekit.net/bgo3voa.css" />
        {/* home-screen install (iPhone uses these instead of the manifest icons) */}
        <link rel="apple-touch-icon" href="/apple-touch-icon.png" />
        <meta name="theme-color" content="#0f172a" />
        <meta name="apple-mobile-web-app-capable" content="yes" />
        <meta name="apple-mobile-web-app-title" content="Backflow Reports" />
      </head>

      <body className ="no-scrollbar h-screen overflow-y-clipped">
        <SessionProvider>
          <DateProvider>
          <ViewProvider>
           <LayoutContent>
              {children}
            </LayoutContent>
            {/* uploads changes saved offline, in order; shows what's waiting */}
            <SyncManager />
            {/* "new version available" - updates never take over mid-stop */}
            <UpdatePrompt />

          </ViewProvider>
          </DateProvider>
        </SessionProvider>
      </body>
    </html>
  );
}
