// Prints every voiced story line as JSON for generate.py: [{id, who, text, say, voice, speed, phone}].
import { voiceLines } from '../../src/story/script/index.js';

process.stdout.write(JSON.stringify(voiceLines(), null, 1));
