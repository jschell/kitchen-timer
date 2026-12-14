import { schedule } from './scheduler.js';
self.onmessage = ({ data }) => {
  try { self.postMessage({ id: data.id, result: schedule(data.gathering, data.options) }); }
  catch (e) { self.postMessage({ id: data.id, error: e.message }); }
};
