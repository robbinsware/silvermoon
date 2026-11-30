import { createApp } from './src/app.js';

const port = Number(process.env.PORT || 3000);
const app = await createApp();
app.listen(port, () => console.log(`Silver Moon Auto running at http://localhost:${port}`));
