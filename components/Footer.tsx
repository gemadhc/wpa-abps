'use client'
import { useRouter, usePathname } from 'next/navigation';
import { ListChecks, Menu } from 'lucide-react';
import { useView } from '@/contexts/ViewContext';

// Bottom navigation: the day's stops and "More" (addresses, gauge, files, sign out).
// Signing out lives on the More page, behind a confirmation - not one tap away here.
export default function Footer(){
	const router = useRouter();
	const pathname = usePathname();
	const { view, setView } = useView();

	if (pathname.includes('/login') || pathname.includes('/reset')) return null;
	if (pathname === '/' && (view.type === 'stop' || view.type === 'report')) return null;

	const items = [
		{
			label: 'Stops',
			Icon: ListChecks,
			active: pathname === '/',
			onClick: () => (pathname === '/' ? setView({ type: 'list' }) : router.push('/')),
		},
		{ label: 'More', Icon: Menu, active: pathname === '/more', onClick: () => router.push('/more') },
	];

	return (
		<nav
			aria-label="Main"
			className="fixed bottom-0 left-0 right-0 z-50 border-t border-slate-200 bg-white shadow-[0_-2px_8px_rgba(0,0,0,0.06)]"
			style={{ paddingBottom: 'env(safe-area-inset-bottom, 0px)' }}
		>
			<div className="flex h-[var(--footer-h)] items-stretch">
				{items.map(({ label, Icon, active, onClick }) => (
					<button
						key={label}
						type="button"
						onClick={onClick}
						aria-current={active ? 'page' : undefined}
						className={`relative flex flex-1 flex-col items-center justify-center gap-0.5 text-sm font-medium ${
							active ? 'text-slate-900' : 'text-slate-600'
						}`}
					>
						{active && <span className="absolute top-0 h-1 w-12 rounded-b-full bg-slate-800" aria-hidden />}
						<Icon className="h-6 w-6" aria-hidden />
						{label}
					</button>
				))}
			</div>
		</nav>
	);
}
