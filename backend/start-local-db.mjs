import { MongoMemoryServer } from 'mongodb-memory-server-core';

const mongod = await MongoMemoryServer.create({
  instance: { port: 27117, dbName: '7heaven_crm' }
});

console.log('LOCAL_MONGO_URI=' + mongod.getUri());

process.on('SIGINT', async () => { await mongod.stop(); process.exit(0); });
process.on('SIGTERM', async () => { await mongod.stop(); process.exit(0); });
