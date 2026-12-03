'use client'

import { useEffect } from 'react'
import { useRouter } from 'next/navigation'
import { SkeletonCards } from '@/components/ui'
import { getReport } from '@/lib/reports_db'

// Old address of a test report (bookmarks, history). Reports open inside the
// main screen now (Back, unsaved-changes check, sync): hand over and redirect.
export default function ClientComponent({ reportID, deviceID }) {
	const router = useRouter()

	useEffect(() => {
		let cancelled = false
		getReport(reportID)
			.catch(() => null)
			.then((saved) => {
				if (cancelled) return
				try {
					localStorage.setItem('viewState', JSON.stringify({ type: 'report', reportID, deviceID, stopID: saved?.stopID }))
				} catch {
					// no storage: the list opens instead
				}
				router.replace('/')
			})
		return () => { cancelled = true }
	}, [router, reportID, deviceID])

	return <SkeletonCards count={3} className="p-4 pt-header" />
}
