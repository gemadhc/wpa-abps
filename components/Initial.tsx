// components/Initial.jsx
'use client';
import InitialDC from '../forms/InitialDC';
import InitialRP from '../forms/InitialRP';
import InitialXVB from '../forms/InitialXVB';
import InitialAG from '../forms/InitialAG';
import Approved from '../forms/Approved';
import System from '../forms/System';
import Remarks from '../forms/Remarks';
import { useReport } from "../contexts/ReportContext";

export default function Initial() {
  const {formData} = useReport()
  // Render appropriate device form (device type exists in merged formData)
  const deviceType = formData?.type;

  const renderDeviceForm = () => {
    switch (deviceType) {
      case 'DC':
      case 'DCDA':
      case 'DCDAII':
        return (
          <InitialDC />
        );
      case 'RP':
      case 'RPDA':
      case 'RPDAII':
        return <InitialRP  />;
      case 'PVB':
      case 'SVB':
      case 'AVB':
        return <InitialXVB />;
      case 'AG':
        return <InitialAG />;
      default:
        return <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">Choose the assembly type on the Device tab to see its readings.</p>;
    }
  };

  // readings use the number pad docked at the bottom of the report (components/Results.tsx)
  return (
    <div className="space-y-6">
      <Approved />
      {renderDeviceForm()}
      <System />
      <Remarks />
    </div>
  );
}
