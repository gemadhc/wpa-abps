'use client'

import { useEffect } from 'react'
import { useRouter } from 'next/navigation'
import { SkeletonCards } from '@/components/ui'

// Old address of a stop (bookmarks, history). Stops open inside the main
// screen now, with working Back navigation: hand over and redirect.
export default function ClientComponent({ stopID }) {
	const router = useRouter()

	useEffect(() => {
		try {
			localStorage.setItem('viewState', JSON.stringify({ type: 'stop', stopID }))
		} catch {
			// no storage: the list opens instead
		}
		router.replace('/')
	}, [router, stopID])

	return <SkeletonCards count={3} className="p-4 pt-header" />
}
