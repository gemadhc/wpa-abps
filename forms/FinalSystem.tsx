import FormLayout from "../layouts/FormLayout"

export default function FinalSystem(){
	const fields = [
		{ name: 'repair_pass', label: 'Pass', type: "checkbox", full: false, exclusive: 'repair_fail' },
		{ name: 'repair_fail', label: 'Fail', type: "checkbox", full: false, exclusive: 'repair_pass' },
	]
	return (
		<FormLayout
			fields={fields}
			title="Repair test"
			hasTitle={true}
		/>
	)
}
