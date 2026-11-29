import { Router } from 'express';
import {
  getAllCrew,
  createCrewMember,
  updateCrewMember,
  deleteCrewMember,
  logCrewWagesToSpend,
  getCrewFields,
  createCrewField,
  updateCrewField,
  reorderCrewFields,
  deleteCrewField,
} from '../controllers/crewController.js';

const router = Router();

router.get('/fields',             getCrewFields);
router.post('/fields',            createCrewField);
router.put('/fields/reorder',     reorderCrewFields);
router.put('/fields/:fieldId',    updateCrewField);
router.delete('/fields/:fieldId', deleteCrewField);

router.post('/log-wages', logCrewWagesToSpend);
router.get('/',           getAllCrew);
router.post('/',          createCrewMember);
router.put('/:id',        updateCrewMember);
router.delete('/:id',     deleteCrewMember);

export default router;
