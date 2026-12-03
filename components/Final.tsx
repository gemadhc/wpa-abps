'use client'
import Parts from "../forms/Parts"
import FinalSystem from "../forms/FinalSystem"
import FinalDC from "../forms/FinalDC"
import FinalRP from "../forms/FinalRP"
import FinalXVB from "../forms/FinalXVB"
import FinalAG from "../forms/FinalAG"
import { useReport } from "../contexts/ReportContext";

// Repairs tab. Readings use the number pad docked at the bottom of the report.
export default function Final(){
	const { formData } = useReport()
	const deviceType = formData?.type;

	const renderDeviceForm = () => {
		switch (deviceType) {
			case "DC":
			case "DCDA":
			case "DCDAII":
				return <FinalDC />;
			case "RP":
			case "RPDA":
			case "RPDAII":
				return <FinalRP />;
			case "PVB":
			case "SVB":
			case "AVB":
				return <FinalXVB />;
			case "AG":
				return <FinalAG />;
			default:
				return <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">Choose the assembly type on the Device tab to see its readings.</p>;
		}
	};

	if (deviceType === "AG") {
		return <p className="rounded-xl bg-white p-4 text-sm text-slate-700">Air gaps have no repair readings.</p>;
	}

	return (
		<div className="space-y-6">
			{!formData?.initialTest_fail && (
				<p className="rounded-xl bg-slate-200 p-3 text-sm text-slate-800">
					Only needed when the initial test failed.
				</p>
			)}
			<Parts />
			{renderDeviceForm()}
			<FinalSystem />
		</div>
	)
}
