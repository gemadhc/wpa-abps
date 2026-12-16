'use client'
import { usePathname } from 'next/navigation';
import OnlineChecker from "@/components/OnlineChecker";
import { SyncChip } from "@/components/SyncManager";
import { useView } from '@/contexts/ViewContext';
import { useDate } from '@/contexts/DateContext';
import { formatDay } from '@/lib/format';
import { ChevronDown } from 'lucide-react';

// Top bar for the list and More screens: the day's progress, sync and signal.
// (Stop and report screens have their own headers with Back + sync.)
export default function Header() {
	const { view } = useView();
	const { date, today, progress, dayToolsOpen, setDayToolsOpen } = useDate();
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
							{/* tap the date: change day / search stops */}
							<button
								type="button"
								onClick={() => setDayToolsOpen((open) => !open)}
								aria-expanded={dayToolsOpen}
								aria-controls="day-tools"
								className="-mx-2 flex min-h-8 max-w-full items-center gap-1 rounded-lg px-2 text-left text-sm font-semibold active:bg-white/10"
							>
								<span className="truncate">
									{date === today ? `Today · ${formatDay(date)}` : formatDay(date)}
									<span className="font-normal text-slate-300">
										{progress.total ? ` · ${progress.done} of ${progress.total} done` : ''}
									</span>
								</span>
								<ChevronDown className={`h-4 w-4 shrink-0 transition-transform ${dayToolsOpen ? 'rotate-180' : ''}`} aria-hidden />
							</button>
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
				{/* signal on top, sync status under it - small, so the date line has the room */}
				<div className="flex shrink-0 flex-col items-center gap-1">
					<OnlineChecker compact />
					<SyncChip compact />
				</div>
			</div>
		</header>
	)
}
