const express = require('express');
const chatbotController = require('./chatbotController');
const { requireAuth } = require('../../middleware/auth');

const router = express.Router();

router.use((req, res, next) => {
  console.log(`[Chatbot] Petición entrante: ${req.method} ${req.originalUrl}`);
  next();
});

router.use(requireAuth);

router.get('/cuota', chatbotController.obtenerCuota);
router.post('/', chatbotController.procesarMensaje);

module.exports = router;
