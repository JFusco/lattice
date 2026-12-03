import { renderNote } from '../components/field-note/bindings';
import { inventory } from '../components/page/inventory';
export default { title: 'Components/Field note' };
const instance = inventory.placements.find((p) => p.uid === 'coast')!;
export const WithDisclosure = { render: () => renderNote(instance) };
