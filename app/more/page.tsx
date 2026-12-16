'use client'
import AddressSelection from "../../components/AddressSelection"
import { useState, useEffect } from 'react'
import { FileText, LogOut, ExternalLink, KeyRound } from 'lucide-react'
import Link from 'next/link'
import { requestAddresses, requestGauge } from "../../actions/session.js"
import { format } from "date-fns"
import { reportError } from "@/lib/api"
import { useSession } from "@/helpers/session"
import { useSync } from "@/components/SyncManager"
import { Button, ConfirmDialog, SkeletonCards } from "@/components/ui"

const card = "rounded-2xl bg-white p-4"

export default function Home() {
  const [list, setList] = useState([])
  const [filelist, setFileList] = useState([])
  const [opening, setOpening] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [gauge, setGauge] = useState(null)
  const [confirmSignOut, setConfirmSignOut] = useState(false)
  const [signingOut, setSigningOut] = useState(false)
  const { user, signOut } = useSession()
  const { waiting, failed } = useSync()

  const reload = () => requestAddresses().then(setList).catch(reportError)

  useEffect(() => { reload() }, [])

  useEffect(() => {
    requestGauge().then((data) => { if (data.length) setGauge(data[0]) }).catch(reportError)
  }, [])

  useEffect(() => {
    if (!process.env.GET_FILES) return
    setLoading(true)
    fetch(process.env.GET_FILES, { method: "POST", headers: { "Content-Type": "application/json" } })
      .then((r) => r.json())
      .then((data) => setFileList(Array.isArray(data) ? data : []))
      .catch((err) => reportError(err, "Couldn't load the documents"))
      .finally(() => setLoading(false))
  }, [])

  const openFile = async (itm) => {
    setOpening(itm.ItemId)
    try {
      const res = await fetch(process.env.GET_LINK, {
        method: "POST",
        body: JSON.stringify({ itemId: itm.ItemId }),
        headers: { "Content-Type": "application/json" },
      })
      const data = await res.json()
      const url = data?.link?.webUrl
      if (!url) throw new Error("This document has no link")
      window.open(url, "_blank", "noopener,noreferrer")
    } catch (err) {
      reportError(err, "Couldn't open the document")
    } finally {
      setOpening(null)
    }
  }

  const doSignOut = async () => {
    setSigningOut(true)
    try {
      await signOut()
    } finally {
      setSigningOut(false)
      setConfirmSignOut(false)
    }
  }

  const unsynced = waiting + failed.length

  return (
    <div className="min-h-[100dvh] space-y-3 bg-slate-100 px-4 pt-header pb-footer text-slate-900">
      <div className="h-1" />

      <section className={card} aria-labelledby="route-title">
        <h2 id="route-title" className="mb-2 text-base font-semibold">Route start address</h2>
        <AddressSelection addresses={list} reload={reload} />
      </section>

      <section className={card} aria-labelledby="gauge-title">
        <h2 id="gauge-title" className="mb-2 text-base font-semibold">My gauge</h2>
        {gauge ? (
          <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
            <dt className="text-slate-600">Serial / model</dt>
            <dd>{gauge.serialN} · {gauge.model}</dd>
            <dt className="text-slate-600">Last calibration</dt>
            <dd>{gauge.calibrationDate ? format(gauge.calibrationDate, "MM/dd/yyyy") : '—'}</dd>
          </dl>
        ) : (
          <p className="text-sm text-slate-600">No gauge assigned.</p>
        )}
      </section>

      <section className={card} aria-labelledby="docs-title">
        <h2 id="docs-title" className="mb-2 text-base font-semibold">Documents</h2>
        {loading ? (
          <SkeletonCards count={2} />
        ) : filelist.length ? (
          <ul className="divide-y divide-slate-100">
            {filelist.map((item, ind) => (
              <li key={item.ItemId ?? ind}>
                <button
                  type="button"
                  onClick={() => openFile(item)}
                  disabled={opening === item.ItemId}
                  className="flex min-h-12 w-full items-center gap-3 py-2 text-left disabled:opacity-50"
                >
                  <FileText className="h-5 w-5 shrink-0 text-slate-600" aria-hidden />
                  <span className="flex-1">{item.Name}</span>
                  <ExternalLink className="h-4 w-4 text-slate-500" aria-hidden />
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-slate-600">No documents.</p>
        )}
      </section>

      <section className={card} aria-labelledby="account-title">
        <h2 id="account-title" className="mb-1 text-base font-semibold">Account</h2>
        {user && <p className="mb-3 text-sm text-slate-700">Signed in as {user.name || user.email}</p>}
        <Link href="/password"
          className="mb-2 flex min-h-12 w-full items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-4 font-medium text-slate-800 active:bg-slate-100">
          <KeyRound className="h-5 w-5" aria-hidden /> Change password
        </Link>
        <Button variant="secondary" block className="!text-red-700" onClick={() => setConfirmSignOut(true)}>
          <LogOut className="h-5 w-5" aria-hidden /> Sign out
        </Button>
      </section>

      <ConfirmDialog
        open={confirmSignOut}
        title="Sign out?"
        tone="danger"
        confirmLabel={unsynced ? 'Sign out anyway' : 'Sign out'}
        busy={signingOut}
        onConfirm={doSignOut}
        onCancel={() => setConfirmSignOut(false)}
      >
        {unsynced > 0 ? (
          <p className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-amber-900">
            <strong>{unsynced} change{unsynced === 1 ? '' : 's'} on this phone {unsynced === 1 ? "hasn't" : "haven't"} uploaded yet.</strong>{' '}
            They stay on this phone and upload after the next sign-in, but nobody else can see them until then.
            {!navigator.onLine && ' You also have no signal, so this phone can’t be signed out on the server.'}
          </p>
        ) : (
          <p>You&apos;ll need your password to sign back in.{!navigator.onLine && ' You have no signal right now — you need signal to sign in again.'}</p>
        )}
      </ConfirmDialog>
    </div>
  );
}
