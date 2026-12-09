import FormLayout from "../layouts/FormLayout"

export default function System(){
	const fields = [
		{ name: 'initialTest_system_psid', label: 'System PSI', type: "text", full: true, noKeyboard: true },
		{ name: 'initialTest_dmr', label: 'DMR', type: "text", full: true, noKeyboard: true, leadingZeros: true, maxLength: 20 },
		{ name: 'initialTest_pass', label: 'Pass', type: "checkbox", full: false, exclusive: 'initialTest_fail' },
		{ name: 'initialTest_fail', label: 'Fail', type: "checkbox", full: false, exclusive: 'initialTest_pass' },
		{ name: 'restored', label: "System Restored", type: "checkbox", full: true }
	]

	return (
		<FormLayout
			fields={fields}
			title="System"
			hasTitle={true}
			totalRows={2}
		/>
	)
}
