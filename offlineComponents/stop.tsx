'use client'

import StopBody from '@/components/StopBody';
import { getStops } from '@/lib/stop_db';
import { useState, useEffect } from 'react'
import { ChevronLeft } from 'lucide-react';
import { SkeletonCards } from '@/components/ui';

export default function ClientComponent({ stopID, navigateToReport, navigateToList }) {
	const [stop, setStop] = useState(null)
	const [missing, setMissing] = useState(false)

	useEffect(() => {
		let cancelled = false
		getStops().then((stops) => {
			if (cancelled) return
			const item = stops.find((s) => s.stopID == stopID)
			if (item) setStop(item)
			else setMissing(true)
		}).catch(() => !cancelled && setMissing(true))
		return () => { cancelled = true }
	}, [stopID])

	if (stop) {
		return (
			<div style={{ viewTransitionName: `stop-${stopID}` }}>
				<StopBody item={stop} stopID={stopID} navigateToReport={navigateToReport} onBack={navigateToList} />
			</div>
		)
	}

	return (
		<div className="min-h-[100dvh] bg-slate-100">
			<div className="bg-slate-800 pt-safe text-white">
				<button type="button" onClick={navigateToList} className="flex min-h-12 items-center gap-1 px-3 font-semibold">
					<ChevronLeft className="h-6 w-6" aria-hidden /> Stops
				</button>
			</div>
			{missing ? (
				<div className="p-6 text-center">
					<p className="font-semibold">This stop isn&apos;t saved on this phone.</p>
					<p className="mt-1 text-sm text-slate-600">Open the stop list while online to download it.</p>
				</div>
			) : (
				<SkeletonCards count={3} className="p-4" />
			)}
		</div>
	);
}
