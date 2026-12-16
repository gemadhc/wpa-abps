import './globals.css';
import { SessionProvider } from '@/helpers/session';
import Footer from "../components/Footer"
import Header from "../components/Header"
import { DateProvider } from "@/contexts/DateContext"
import { ViewProvider } from '@/contexts/ViewContext';
import { SyncProvider } from "../components/SyncManager";
import UpdatePrompt from "../components/UpdatePrompt";
import Toast from "../components/Toast";

/* ROOT LAYOUT ----------------------------------------------------------- */
// Header and bottom nav are fixed; screens pad themselves with .pt-header /
// .pb-footer (app/globals.css), which include the phone's safe areas.

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <head>
        <link rel="stylesheet" href="https://use.typekit.net/esh7blp.css" />
        <link rel="stylesheet" href="https://use.typekit.net/bgo3voa.css" />
        {/* home-screen install (iPhone uses these instead of the manifest icons) */}
        <link rel="apple-touch-icon" href="/apple-touch-icon.png" />
        <meta name="theme-color" content="#1e293b" />
        <meta name="apple-mobile-web-app-capable" content="yes" />
        <meta name="apple-mobile-web-app-title" content="Backflow Reports" />
      </head>

      <body className="no-scrollbar min-h-[100dvh] bg-slate-100 text-slate-900">
        <SessionProvider>
          <DateProvider>
            <ViewProvider>
              {/* uploads changes saved offline, in order; every header shows its status */}
              <SyncProvider>
                <Header />
                <main>{children}</main>
                <Footer />
                {/* "new version available" - updates never take over mid-stop */}
                <UpdatePrompt />
                {/* success / error messages: toast() and reportError() */}
                <Toast />
              </SyncProvider>
            </ViewProvider>
          </DateProvider>
        </SessionProvider>
      </body>
    </html>
  );
}
