// The day's bin numbers, as a scrollable row of chips.
export default function Bins({ list = [] }) {
	if (!list.length) return null
	return (
		<div className="flex flex-row items-center gap-2 overflow-x-auto no-scrollbar">
			<span className="shrink-0 text-sm font-semibold text-slate-600">Bins</span>
			{list.map((item, ind) => (
				<span key={item.bin_num ?? ind} className="shrink-0 rounded-full bg-slate-100 px-3 py-1 text-sm font-medium text-slate-900">
					{item.bin_num}
				</span>
			))}
		</div>
	)
}
