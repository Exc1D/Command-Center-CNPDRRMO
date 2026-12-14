import { useStore } from '../lib/store';
import { useShallow } from 'zustand/react/shallow';
import { IncidentForm } from './IncidentForm';
export function EditHazardModal() {
  const {isEditModalOpen,editModalHazard,closeEditModal}=useStore(useShallow(state=>({ isEditModalOpen: state.isEditModalOpen, editModalHazard: state.editModalHazard, closeEditModal: state.closeEditModal })));
  return isEditModalOpen && editModalHazard ? <IncidentForm key={editModalHazard.id} record={editModalHazard} geometry={editModalHazard.geometry} onClose={closeEditModal}/> : null;
}
