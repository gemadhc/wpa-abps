import FormLayout from "../layouts/FormLayout"

export default function Remarks(){
	const fields = [ 
		// shut-off valves: true = on (open), false = off (closed) - same values as before, clearer words
		{ name: 'so1', label: 'Shut-off #1', type:"radio", full: false, trueLabel: 'On (open)', falseLabel: 'Off (closed)' },
		{ name: 'so1_rusted', label: 'Rusted', type:"checkbox", full: false},
		{ name: 'so2', label: 'Shut-off #2', type:"radio", trueLabel: 'On (open)', falseLabel: 'Off (closed)' },
		{ name: 'so2_rusted', label: 'Rusted', type:"checkbox"},
		{ name: 'upstream', label: 'Upstream', type:"radio", full: true, trueLabel: 'On (open)', falseLabel: 'Off (closed)' },
		{ name: 'upstream_rusted', label: 'Rusted', type:"checkbox", full: true},
		{ name: 'comments', label: 'Note', type:"textarea", full: true},
	]

	return(
		<FormLayout 
			fields = {fields}
			title = "Remarks"
			hasTitle = {true}
		/>
	)
}