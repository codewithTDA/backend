const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
const mongoose = require('mongoose');
const ICTAnswer = require('../models/ICTAnswer');
const answers = require('../data/ict-answers');

async function seedAnswers() {
    if (!process.env.MONGO_URI) {
        throw new Error('MONGO_URI must be configured before seeding ICT answers');
    }

    await mongoose.connect(process.env.MONGO_URI);
    await ICTAnswer.syncIndexes();
    const operations = answers.map((answer) => ({
        updateOne: {
            filter: { slug: answer.slug },
            update: {
                $set: {
                    ...answer,
                    language: 'en',
                    subject: 'Indian Contract Act, 1872'
                },
                $unset: { sourceUrl: '' }
            },
            upsert: true
        }
    }));
    const result = await ICTAnswer.bulkWrite(operations);
    console.log(`Seeded ${answers.length} ICT answers (${result.upsertedCount} new).`);
}

seedAnswers()
    .catch((error) => {
        console.error('ICT answer seeding failed:', error);
        process.exitCode = 1;
    })
    .finally(async () => {
        if (mongoose.connection.readyState !== 0) {
            await mongoose.disconnect();
        }
    });
