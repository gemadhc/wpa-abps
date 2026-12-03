'use client'
import { usePathname } from 'next/navigation';
import OnlineChecker from "@/components/OnlineChecker";
import { SyncChip } from "@/components/SyncManager";
import { useView } from '@/contexts/ViewContext';
import { useDate } from '@/contexts/DateContext';
import { formatDay } from '@/lib/format';

// Top bar for the list and More screens: the day's progress, sync and signal.
// (Stop and report screens have their own headers with Back + sync.)
export default function Header() {
	const { view } = useView();
	const { date, today, progress } = useDate();
	const pathname = usePathname();

	if (pathname === '/login' || pathname === '/reset') return null;
	if (pathname === '/' && view.type !== 'list') return null;

	const onList = pathname === '/';
	const allDone = progress.total > 0 && progress.done === progress.total;
	const pct = progress.total ? Math.round((progress.done / progress.total) * 100) : 0;

	return (
		<header
			className="fixed left-0 right-0 top-0 z-50 bg-slate-800 pt-safe text-white"
		>
			<div className="flex h-[var(--header-h)] items-center gap-3 px-4">
				<div className="min-w-0 flex-1">
					{onList ? (
						<>
							<p className="truncate text-sm font-semibold">
								{date === today ? 'Today' : formatDay(date)}
								<span className="font-normal text-slate-300">
									{progress.total ? ` · ${progress.done} of ${progress.total} done` : ''}
								</span>
							</p>
							<div
								className="mt-1 h-1.5 w-full max-w-48 overflow-hidden rounded-full bg-white/20"
								role="progressbar"
								aria-label="Stops completed"
								aria-valuemin={0}
								aria-valuemax={progress.total}
								aria-valuenow={progress.done}
							>
								<div className={`h-full rounded-full ${allDone ? 'bg-green-500' : 'bg-white'}`} style={{ width: `${pct}%` }} />
							</div>
						</>
					) : (
						<p className="text-base font-semibold">More</p>
					)}
				</div>
				<SyncChip />
				<OnlineChecker />
			</div>
		</header>
	)
}
