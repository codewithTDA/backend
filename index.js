const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '.env') });
const express = require('express');
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const cors = require('cors');
const crypto = require('crypto');
const fs = require('fs');
const multer = require('multer');
const sanitizeHtml = require('sanitize-html');
const User = require('./models/User');
const ReviewData = require('./models/ReviewData');
const BlogPost = require('./models/BlogPost');
const ICTAnswer = require('./models/ICTAnswer');

const questionSubjectSuggestions = [
    'Indian Contract Act, 1872',
    'OSH Code, 2020'
];

const app = express();
const PORT = process.env.PORT || 3000;
const isHosted = process.env.NODE_ENV === 'production' || process.env.RENDER === 'true';
const backendPublicUrl = (
    process.env.BACKEND_PUBLIC_URL ||
    (isHosted ? 'https://backend-c1r9.onrender.com' : `http://localhost:${PORT}`)
).replace(/\/+$/, '');
const blogImageDirectory = path.join(__dirname, 'uploads', 'blog-images');
const blogPdfDirectory = path.join(__dirname, 'uploads', 'blog-pdfs');
const questionPdfDirectory = path.join(__dirname, 'uploads', 'question-pdfs');
const blogUpload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 15 * 1024 * 1024 }
}).fields([
    { name: 'image', maxCount: 1 },
    { name: 'articlePdf', maxCount: 1 }
]);
const questionPdfUpload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 15 * 1024 * 1024, files: 1 }
}).single('answerPdf');

const contactFormDataSchema = new mongoose.Schema({}, {
    strict: false,
    timestamps: true
});
const ContactFormData = mongoose.model('ContactFormData', contactFormDataSchema);

app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(cors({
    origin(origin, callback) {
        if (!origin) return callback(null, true);
        let parsedOrigin;
        try {
            parsedOrigin = new URL(origin);
        } catch {
            return callback(null, false);
        }
        const isLocalOrigin = ['localhost', '127.0.0.1', '::1', '[::1]'].includes(parsedOrigin.hostname);
        const isLiveOrigin = parsedOrigin.origin === 'https://lownotes.vercel.app';
        return callback(null, isLocalOrigin || isLiveOrigin);
    },
    credentials: true
}));
app.use('/uploads/blog-images', express.static(blogImageDirectory, {
    maxAge: '7d',
    setHeaders(response) {
        response.setHeader('X-Content-Type-Options', 'nosniff');
    }
}));
app.use('/uploads/blog-pdfs', express.static(blogPdfDirectory, {
    setHeaders(response) {
        response.setHeader('Content-Disposition', 'inline');
        response.setHeader('Cache-Control', 'no-store');
        response.setHeader('X-Content-Type-Options', 'nosniff');
    }
}));
app.use('/uploads/question-pdfs', express.static(questionPdfDirectory, {
    setHeaders(response) {
        response.setHeader('Content-Disposition', 'inline');
        response.setHeader('Cache-Control', 'no-store');
        response.setHeader('X-Content-Type-Options', 'nosniff');
    }
}));
app.get('/uploads/blog-pdfs/:filename', serveGridFsPdf('blogPdfs'));
app.get('/uploads/question-pdfs/:filename', serveGridFsPdf('questionPdfs'));

mongoose.connect(process.env.MONGO_URI)
    .then(() => console.log('MongoDB Connected Successfully'))
    .catch((error) => console.error('MongoDB Connection Error:', error));

app.get('/api/verify-token', (req, res) => {
    const authHeader = req.headers.authorization;
    const token = authHeader && authHeader.split(' ')[1];
    if (!token || !authHeader.startsWith('Bearer ')) {
        return res.status(401).json({ valid: false, message: 'No token provided' });
    }

    jwt.verify(token, process.env.JWT_SECRET, (error, decodedUser) => {
        if (error) {
            return res.status(403).json({ valid: false, message: 'Token invalid ya expire ho chuka hai' });
        }
        return res.status(200).json({ valid: true, user: decodedUser });
    });
});

app.post('/api/register', async (req, res) => {
    try {
        const { name, email, password } = req.body;
        if (typeof name !== 'string' || !name.trim()) {
            return res.status(400).json({ message: 'Name is required' });
        }
        if (typeof email !== 'string' || !email.trim() ||
            typeof password !== 'string' || password.length < 1) {
            return res.status(400).json({ message: 'Valid email and password are required' });
        }
        const normalizedEmail = email.trim().toLowerCase();
        const existingUser = await User.findOne({ email: normalizedEmail });
        if (existingUser) {
            return res.status(400).json({ message: 'User already exists!' });
        }
        const hashedPassword = await bcrypt.hash(password, 10);
        const newUser = new User({
            name: name.trim(),
            email: normalizedEmail,
            password: hashedPassword
        });
        await newUser.save();
        return res.status(201).json({ message: 'User registered successfully!' });
    } catch (error) {
        console.error('Registration error:', error);
        return res.status(500).json({ message: 'Server error' });
    }
});

app.post('/api/login', async (req, res) => {
    try {
        const { email, password } = req.body;
        const user = await User.findOne({
            email: typeof email === 'string' ? email.trim().toLowerCase() : ''
        });
        if (!user || typeof password !== 'string' || !(await bcrypt.compare(password, user.password))) {
            return res.status(400).json({ message: 'Invalid email or password' });
        }
        const token = jwt.sign(
            { userId: user._id, email: user.email, name: user.name },
            process.env.JWT_SECRET,
            { expiresIn: '10d' }
        );
        return res.status(200).json({
            message: 'Login successful!',
            token,
            user: { id: user._id, name: user.name, email: user.email }
        });
    } catch (error) {
        console.error('Login error:', error);
        return res.status(500).json({ message: 'Server error' });
    }
});

app.post('/api/reviewData', async (req, res) => {
    const authHeader = req.headers.authorization;
    const token = authHeader && authHeader.split(' ')[1];
    if (!token || !authHeader.startsWith('Bearer ')) {
        return res.status(401).json({ message: 'Bearer token is required' });
    }

    let decodedUser;
    try {
        decodedUser = jwt.verify(token, process.env.JWT_SECRET);
    } catch {
        return res.status(403).json({ message: 'Token invalid ya expire ho chuka hai' });
    }
    if (!decodedUser || typeof decodedUser !== 'object' ||
        typeof decodedUser.name !== 'string' || !decodedUser.name.trim()) {
        return res.status(401).json({ message: 'Token does not contain a valid user name' });
    }
    if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
        return res.status(400).json({ message: 'Review data is required' });
    }
    const { rating } = req.body;
    if (typeof rating !== 'number' && typeof rating !== 'string') {
        return res.status(400).json({ message: 'A valid rating is required' });
    }

    try {
        const reviewData = await ReviewData.create({
            name: decodedUser.name.trim(),
            rating
        });
        return res.status(201).json({
            message: 'Review submitted successfully',
            id: reviewData._id
        });
    } catch (error) {
        console.error('Review submission error:', error);
        return res.status(500).json({ message: 'Unable to save review' });
    }
});

app.post('/api/contactFormData', async (req, res) => {
    if (!req.body || typeof req.body !== 'object' ||
        Array.isArray(req.body) || Object.keys(req.body).length === 0) {
        return res.status(400).json({ message: 'Contact form data is required' });
    }
    try {
        const contactFormData = await ContactFormData.create(req.body);
        return res.status(201).json({
            message: 'Contact form submitted successfully',
            id: contactFormData._id
        });
    } catch (error) {
        console.error('Contact form submission error:', error);
        return res.status(500).json({ message: 'Unable to save contact form data' });
    }
});

app.get('/api/ictanswer', async (req, res) => {
    const language = req.query.language === undefined
        ? 'en'
        : typeof req.query.language === 'string'
            ? req.query.language.trim().toLowerCase()
            : '';
    const subject = req.query.subject === undefined
        ? ''
        : typeof req.query.subject === 'string'
            ? req.query.subject.trim()
            : null;
    if (!['en', 'hi'].includes(language)) {
        return res.status(400).json({ message: 'Language must be en or hi' });
    }
    if (subject === null) {
        return res.status(400).json({ message: 'Subject must be a single string' });
    }

    const conditions = [{
        $or: language === 'en'
            ? [{ language: 'en' }, { language: { $exists: false } }]
            : [{ language }]
    }];
    if (subject) {
        const subjectConditions = language === 'en' &&
            subject === 'Indian Contract Act, 1872'
            ? [{ subject }, { subject: { $exists: false } }]
            : [{ subject }];
        conditions.push({
            $or: subjectConditions
        });
    }

    try {
        const answers = await ICTAnswer.find({
            published: true,
            $and: conditions
        })
            .sort({ createdAt: -1, questionNumber: -1 })
            .select('questionNumber slug question summary language subject')
            .lean();
        return res.json({
            language,
            results: answers.map((answer) => ({
                ...answer,
                language: answer.language || 'en',
                subject: answer.subject || 'Indian Contract Act, 1872'
            }))
        });
    } catch (error) {
        console.error('ICT answers listing error:', error);
        return res.status(500).json({ message: 'Unable to load questions' });
    }
});

app.get('/api/ictanswer/subjects', async (req, res) => {
    const language = req.query.language === undefined
        ? 'en'
        : typeof req.query.language === 'string'
            ? req.query.language.trim().toLowerCase()
            : '';
    if (!['en', 'hi'].includes(language)) {
        return res.status(400).json({ message: 'Language must be en or hi' });
    }

    try {
        const languageFilter = language === 'en'
            ? { $or: [{ language: 'en' }, { language: { $exists: false } }] }
            : { language };
        const storedSubjects = await ICTAnswer.distinct('subject', {
            published: true,
            ...languageFilter
        });
        const subjects = [...new Set([
            ...questionSubjectSuggestions,
            ...storedSubjects.filter((subject) => typeof subject === 'string' && subject.trim())
        ])].sort((a, b) => a.localeCompare(b));
        return res.json({ language, subjects });
    } catch (error) {
        console.error('Question subjects listing error:', error);
        return res.status(500).json({ message: 'Unable to load question subjects' });
    }
});

app.get('/api/ictanswer/:slug', async (req, res) => {
    const language = req.query.language === undefined
        ? 'en'
        : typeof req.query.language === 'string'
            ? req.query.language.trim().toLowerCase()
            : '';
    if (!['en', 'hi'].includes(language)) {
        return res.status(400).json({ message: 'Language must be en or hi' });
    }

    try {
        const answer = await ICTAnswer.findOne({
            slug: req.params.slug,
            published: true,
            $or: language === 'en'
                ? [{ language: 'en' }, { language: { $exists: false } }]
                : [{ language }]
        }).select('-__v');
        if (!answer) return res.status(404).json({ message: 'Question answer not found' });
        return res.json({
            ...answer.toObject(),
            answer: sanitizeHtml(answer.answer, blogHtmlOptions),
            htmlContent: sanitizeHtml(answer.htmlContent || '', pastedHtmlOptions),
            answerPdfUrl: toPublicQuestionPdfUrl(answer.answerPdfUrl)
        });
    } catch (error) {
        console.error('ICT answer lookup error:', error);
        return res.status(500).json({ message: 'Unable to load this answer' });
    }
});

function escapeRegex(value) {
    return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function toBlogSummary(post, frontendUrl) {
    const imageUrl = post.imageUrl || '';
    return {
        id: post._id,
        title: post.title,
        slug: post.slug,
        summary: post.summary,
        author: post.author,
        imageUrl: imageUrl.startsWith('/uploads/blog-images/')
            ? `${backendPublicUrl}${imageUrl}`
            : imageUrl,
        tags: post.tags,
        createdAt: post.createdAt,
        url: `${frontendUrl}/blog-post.html?slug=${encodeURIComponent(post.slug)}`
    };
}

function parseBlogUpload(req, res, next) {
    blogUpload(req, res, (error) => {
        if (!error) {
            req.blogImageFile = req.files && req.files.image ? req.files.image[0] : null;
            req.blogPdfFile = req.files && req.files.articlePdf ? req.files.articlePdf[0] : null;
            return next();
        }
        if (error instanceof multer.MulterError && error.code === 'LIMIT_FILE_SIZE') {
            const message = error.field === 'image'
                ? 'Cover image must be 5 MB or smaller'
                : 'Article PDF must be 15 MB or smaller';
            return res.status(413).json({ message });
        }
        return res.status(400).json({ message: error.message || 'Unable to receive article files' });
    });
}

function parseQuestionPdfUpload(req, res, next) {
    questionPdfUpload(req, res, (error) => {
        if (!error) return next();
        if (error instanceof multer.MulterError && error.code === 'LIMIT_FILE_SIZE') {
            return res.status(413).json({ message: 'Answer PDF must be 15 MB or smaller' });
        }
        return res.status(400).json({ message: error.message || 'Unable to receive the answer PDF' });
    });
}

function isStoredQuestionPdf(pdfUrl) {
    return typeof pdfUrl === 'string' &&
        /^\/uploads\/question-pdfs\/(?:[a-f0-9]{24}|[a-f0-9]{32})\.pdf$/.test(pdfUrl);
}

function toPublicQuestionPdfUrl(pdfUrl) {
    return isStoredQuestionPdf(pdfUrl) ? `${backendPublicUrl}${pdfUrl}` : '';
}

const pdfBuckets = new Map();

async function getPdfBucket(bucketName) {
    if (mongoose.connection.readyState !== 1) {
        await mongoose.connection.asPromise();
    }
    if (!pdfBuckets.has(bucketName)) {
        pdfBuckets.set(bucketName, new mongoose.mongo.GridFSBucket(mongoose.connection.db, { bucketName }));
    }
    return pdfBuckets.get(bucketName);
}

function serveGridFsPdf(bucketName) {
    return async (req, res) => {
        const match = /^([a-f0-9]{24})\.pdf$/i.exec(req.params.filename);
        if (!match) return res.sendStatus(404);

        try {
            const fileId = new mongoose.mongo.ObjectId(match[1]);
            const bucket = await getPdfBucket(bucketName);
            const [file] = await bucket.find({ _id: fileId }).limit(1).toArray();
            if (!file) return res.sendStatus(404);

            res.set({
                'Content-Type': 'application/pdf',
                'Content-Disposition': 'inline',
                'Content-Length': file.length,
                'Cache-Control': 'no-store',
                'X-Content-Type-Options': 'nosniff'
            });
            const download = bucket.openDownloadStream(fileId);
            download.on('error', (error) => {
                console.error('GridFS PDF streaming error:', error);
                if (res.headersSent) res.destroy(error);
                else res.status(500).end('Unable to load PDF');
            });
            download.pipe(res);
        } catch (error) {
            console.error('GridFS PDF lookup error:', error);
            return res.status(500).json({ message: 'Unable to load PDF' });
        }
    };
}

async function savePdfToGridFs(bucketName, file, fallbackName, urlPrefix) {
    const header = file.buffer.subarray(0, 1024);
    if (!header.includes(Buffer.from('%PDF-')) ||
        !['application/pdf', 'application/octet-stream'].includes(file.mimetype)) {
        const error = new Error('Choose a valid PDF file');
        error.statusCode = 400;
        throw error;
    }

    const originalName = path.basename(file.originalname.replace(/\\/g, '/'))
        .replace(/[\u0000-\u001f\u007f]/g, '')
        .slice(0, 255) || fallbackName;
    const fileId = new mongoose.mongo.ObjectId();
    const bucket = await getPdfBucket(bucketName);
    const upload = bucket.openUploadStreamWithId(fileId, `${fileId.toHexString()}.pdf`, {
        contentType: 'application/pdf',
        metadata: { originalName }
    });
    try {
        await new Promise((resolve, reject) => {
            upload.once('error', reject);
            upload.once('finish', resolve);
            upload.end(file.buffer);
        });
    } catch (error) {
        try {
            await upload.abort();
        } catch (abortError) {
            console.error('Unable to abort incomplete GridFS PDF upload:', abortError);
        }
        throw error;
    }
    return {
        url: `/uploads/${urlPrefix}/${fileId.toHexString()}.pdf`,
        name: originalName
    };
}

async function removeStoredPdf(bucketName, directory, pdfUrl) {
    const filename = path.basename(pdfUrl);
    const fileIdHex = filename.slice(0, -4);
    if (!/^[a-f0-9]{24}$/i.test(fileIdHex)) {
        await fs.promises.unlink(path.join(directory, filename));
        return;
    }
    const fileId = new mongoose.mongo.ObjectId(fileIdHex);
    const bucket = await getPdfBucket(bucketName);
    const [file] = await bucket.find({ _id: fileId }).limit(1).toArray();
    if (file) {
        await bucket.delete(fileId);
        return;
    }
    await fs.promises.unlink(path.join(directory, filename));
}

async function saveQuestionPdf(file) {
    return savePdfToGridFs('questionPdfs', file, 'answer.pdf', 'question-pdfs');
}

async function cleanupQuestionPdfIfUnused(pdfUrl) {
    if (!isStoredQuestionPdf(pdfUrl)) return '';
    try {
        if (await ICTAnswer.countDocuments({ answerPdfUrl: pdfUrl })) return '';
        await removeStoredPdf('questionPdfs', questionPdfDirectory, pdfUrl);
        return '';
    } catch (error) {
        if (error.code === 'ENOENT') return '';
        console.error('Question PDF cleanup error:', error);
        return ' The old PDF file could not be removed from the server.';
    }
}

async function removeNewQuestionPdf(pdfUrl) {
    if (!isStoredQuestionPdf(pdfUrl)) return;
    try {
        await removeStoredPdf('questionPdfs', questionPdfDirectory, pdfUrl);
    } catch (error) {
        if (error.code !== 'ENOENT') console.error('Unable to remove an unclaimed question PDF:', error);
    }
}

function isStoredBlogImage(imageUrl) {
    return typeof imageUrl === 'string' &&
        /^\/uploads\/blog-images\/[a-f0-9]{32}\.(?:jpg|png|webp)$/.test(imageUrl);
}

function isStoredBlogPdf(pdfUrl) {
    return typeof pdfUrl === 'string' &&
        /^\/uploads\/blog-pdfs\/(?:[a-f0-9]{24}|[a-f0-9]{32})\.pdf$/.test(pdfUrl);
}

function toPublicBlogPdfUrl(pdfUrl) {
    return isStoredBlogPdf(pdfUrl) ? `${backendPublicUrl}${pdfUrl}` : '';
}

async function saveBlogImage(file) {
    const buffer = file.buffer;
    if (buffer.length > 5 * 1024 * 1024) {
        const error = new Error('Cover image must be 5 MB or smaller');
        error.statusCode = 413;
        throw error;
    }
    let extension;
    let expectedMimeType;
    if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
        extension = '.jpg';
        expectedMimeType = 'image/jpeg';
    } else if (buffer.length >= 8 &&
        buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) {
        extension = '.png';
        expectedMimeType = 'image/png';
    } else if (buffer.length >= 12 &&
        buffer.toString('ascii', 0, 4) === 'RIFF' &&
        buffer.toString('ascii', 8, 12) === 'WEBP') {
        extension = '.webp';
        expectedMimeType = 'image/webp';
    } else {
        const error = new Error('Choose a valid JPG, PNG, or WebP image');
        error.statusCode = 400;
        throw error;
    }
    if (file.mimetype !== expectedMimeType) {
        const error = new Error('Image file type does not match its contents');
        error.statusCode = 400;
        throw error;
    }

    await fs.promises.mkdir(blogImageDirectory, { recursive: true });
    const filename = `${crypto.randomBytes(16).toString('hex')}${extension}`;
    await fs.promises.writeFile(path.join(blogImageDirectory, filename), buffer, { flag: 'wx' });
    return `/uploads/blog-images/${filename}`;
}

async function saveBlogPdf(file) {
    return savePdfToGridFs('blogPdfs', file, 'article.pdf', 'blog-pdfs');
}

async function cleanupBlogImageIfUnused(imageUrl) {
    if (!isStoredBlogImage(imageUrl)) return '';
    try {
        if (await BlogPost.countDocuments({ imageUrl })) return '';
        await fs.promises.unlink(path.join(blogImageDirectory, path.basename(imageUrl)));
        return '';
    } catch (error) {
        if (error.code === 'ENOENT') return '';
        console.error('Blog image cleanup error:', error);
        return ' The old image file could not be removed from the server.';
    }
}

async function cleanupBlogPdfIfUnused(pdfUrl) {
    if (!isStoredBlogPdf(pdfUrl)) return '';
    try {
        if (await BlogPost.countDocuments({ articlePdfUrl: pdfUrl })) return '';
        await removeStoredPdf('blogPdfs', blogPdfDirectory, pdfUrl);
        return '';
    } catch (error) {
        if (error.code === 'ENOENT') return '';
        console.error('Blog PDF cleanup error:', error);
        return ' The old PDF file could not be removed from the server.';
    }
}

async function removeNewBlogImage(imageUrl) {
    if (!isStoredBlogImage(imageUrl)) return;
    try {
        await fs.promises.unlink(path.join(blogImageDirectory, path.basename(imageUrl)));
    } catch (error) {
        if (error.code !== 'ENOENT') console.error('Unable to remove an unclaimed blog image:', error);
    }
}

async function removeNewBlogPdf(pdfUrl) {
    if (!isStoredBlogPdf(pdfUrl)) return;
    try {
        await removeStoredPdf('blogPdfs', blogPdfDirectory, pdfUrl);
    } catch (error) {
        if (error.code !== 'ENOENT') console.error('Unable to remove an unclaimed blog PDF:', error);
    }
}

const blogHtmlOptions = {
    allowedTags: ['h2', 'h3', 'p', 'strong', 'em', 'u', 's', 'ol', 'ul', 'li', 'blockquote', 'a', 'br', 'span'],
    allowedAttributes: { a: ['href', 'target', 'rel'], span: ['style'] },
    allowedStyles: {
        span: {
            color: [
                /^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i,
                /^(?:rgb|rgba|hsl|hsla)\([\w.%+\/, -]+\)$/i,
                /^[a-z]{3,20}$/i
            ],
            'background-color': [
                /^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i,
                /^(?:rgb|rgba|hsl|hsla)\([\w.%+\/, -]+\)$/i,
                /^[a-z]{3,20}$/i
            ]
        }
    },
    allowedSchemes: ['http', 'https', 'mailto']
};

// Embedded CSS is rendered only inside sandboxed previews with scripts disabled.
const pastedHtmlOptions = {
    allowedTags: [
        ...sanitizeHtml.defaults.allowedTags,
        'html', 'head', 'body', 'title', 'meta', 'style', 'main', 'header',
        'footer', 'section', 'article', 'span', 'figure', 'figcaption', 'picture',
        'source', 'video', 'audio', 'details', 'summary', 'mark', 'small', 'time'
    ],
    allowedAttributes: {
        '*': ['class', 'id', 'style', 'title', 'lang', 'dir', 'width', 'height', 'align', 'color', 'bgcolor'],
        a: ['href', 'target', 'rel'],
        img: ['src', 'alt', 'width', 'height', 'loading'],
        meta: ['charset', 'name', 'content']
    },
    allowedSchemes: ['http', 'https', 'mailto', 'data'],
    allowVulnerableTags: true
};

function requireAdminKey(req, res, next) {
    const configuredKey = process.env.BLOG_ADMIN_KEY;
    const providedKey = req.get('x-admin-key') || '';
    if (!configuredKey) {
        return res.status(503).json({ message: 'Admin publishing is not configured on the server' });
    }
    const expected = Buffer.from(configuredKey);
    const provided = Buffer.from(providedKey);
    if (expected.length !== provided.length || !crypto.timingSafeEqual(expected, provided)) {
        return res.status(401).json({ message: 'Valid admin key required' });
    }
    return next();
}

function hasRenderableHtmlContent(html) {
    return /<(?:p|h[1-6]|div|span|main|header|footer|section|article|table|img|video|audio|ul|ol|blockquote|pre|hr)\b/i.test(html);
}

function getQuestionInput(input) {
    if (input.htmlContent !== undefined && typeof input.htmlContent !== 'string') {
        return { error: 'HTML content must be text' };
    }
    if ((typeof input.answer === 'string' && input.answer.length > 40000) ||
        (typeof input.htmlContent === 'string' && input.htmlContent.length > 40000)) {
        return { error: 'A question field exceeds the allowed length' };
    }
    const language = typeof input.language === 'string' ? input.language.trim().toLowerCase() : '';
    const subject = typeof input.subject === 'string' ? input.subject.trim() : '';
    const question = typeof input.question === 'string' ? input.question.trim() : '';
    const summary = typeof input.summary === 'string' ? input.summary.trim() : '';
    const answer = typeof input.answer === 'string'
        ? sanitizeHtml(input.answer.trim(), blogHtmlOptions)
        : '';
    const htmlContent = typeof input.htmlContent === 'string'
        ? sanitizeHtml(input.htmlContent.trim(), pastedHtmlOptions)
        : '';
    const answerText = sanitizeHtml(answer, { allowedTags: [], allowedAttributes: {} }).trim();
    const htmlText = sanitizeHtml(htmlContent, { allowedTags: [], allowedAttributes: {} }).trim();
    if (!['en', 'hi'].includes(language)) {
        return { error: 'Language must be en or hi' };
    }
    if (!subject || !question ||
        (!answerText && !htmlText && !hasRenderableHtmlContent(htmlContent))) {
        return { error: 'Subject, question, and answer are required' };
    }
    if (subject.length > 120 || question.length > 300 ||
        summary.length > 500 || answer.length > 40000 || htmlContent.length > 40000) {
        return { error: 'A question field exceeds the allowed length' };
    }
    if (input.summary !== undefined && typeof input.summary !== 'string') {
        return { error: 'Summary must be text' };
    }

    return {
        value: {
            language,
            subject,
            question,
            summary: summary || question.slice(0, 500),
            answer,
            htmlContent
        }
    };
}

function getQuestionScope(language, subject) {
    const languageCondition = language === 'en'
        ? { $or: [{ language: 'en' }, { language: { $exists: false } }] }
        : { language };
    const subjectCondition = language === 'en' &&
        subject === 'Indian Contract Act, 1872'
        ? { $or: [{ subject }, { subject: { $exists: false } }] }
        : { subject };
    return { $and: [languageCondition, subjectCondition] };
}

async function getNextQuestionNumber(language, subject) {
    const latestQuestion = await ICTAnswer.findOne(getQuestionScope(language, subject))
        .sort({ questionNumber: -1 })
        .select('questionNumber')
        .lean();
    return latestQuestion ? latestQuestion.questionNumber + 1 : 1;
}

function publicQuestionDetails(question) {
    return {
        questionNumber: question.questionNumber,
        slug: question.slug,
        language: question.language,
        subject: question.subject,
        answerPdfUrl: toPublicQuestionPdfUrl(question.answerPdfUrl),
        answerPdfName: question.answerPdfName || ''
    };
}

app.post('/api/admin/ictanswer', requireAdminKey, parseQuestionPdfUpload, async (req, res) => {
    if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
        return res.status(400).json({ message: 'Question details are required' });
    }
    const parsed = getQuestionInput(req.body);
    if (parsed.error) return res.status(400).json({ message: parsed.error });

    let uploadedPdfUrl = '';
    try {
        const questionNumber = await getNextQuestionNumber(parsed.value.language, parsed.value.subject);
        const slugBase = slugFromTitle(parsed.value.question).replace(/^article-/, 'question-');
        const slug = `${slugBase}-${parsed.value.language}-${crypto.randomBytes(6).toString('hex')}`;
        const uploadedPdf = req.file ? await saveQuestionPdf(req.file) : null;
        uploadedPdfUrl = uploadedPdf ? uploadedPdf.url : '';
        const createdQuestion = await ICTAnswer.create({
            ...parsed.value,
            answerPdfUrl: uploadedPdfUrl,
            answerPdfName: uploadedPdf ? uploadedPdf.name : '',
            questionNumber,
            slug,
            landmarkJudgments: [],
            published: true
        });
        return res.status(201).json({
            message: 'Question published successfully',
            question: publicQuestionDetails(createdQuestion)
        });
    } catch (error) {
        await removeNewQuestionPdf(uploadedPdfUrl);
        if (error && error.code === 11000) {
            return res.status(409).json({ message: 'A question was submitted at the same time. Please try again.' });
        }
        console.error('Question publishing error:', error);
        return res.status(error.statusCode || 500).json({
            message: error.message || 'Unable to publish question'
        });
    }
});

app.put('/api/admin/ictanswer/:slug', requireAdminKey, parseQuestionPdfUpload, async (req, res) => {
    if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
        return res.status(400).json({ message: 'Question details are required' });
    }
    const parsed = getQuestionInput(req.body);
    if (parsed.error) return res.status(400).json({ message: parsed.error });
    const languageCondition = parsed.value.language === 'en'
        ? [{ language: 'en' }, { language: { $exists: false } }]
        : [{ language: parsed.value.language }];

    let uploadedPdfUrl = '';
    try {
        const existingQuestion = await ICTAnswer.findOne({
            slug: req.params.slug,
            published: true,
            $or: languageCondition
        });
        if (!existingQuestion) {
            return res.status(404).json({ message: 'Question not found' });
        }

        const existingSubject = existingQuestion.subject || 'Indian Contract Act, 1872';
        const questionNumber = parsed.value.subject === existingSubject
            ? existingQuestion.questionNumber
            : await getNextQuestionNumber(parsed.value.language, parsed.value.subject);
        const previousPdfUrl = existingQuestion.answerPdfUrl;
        const uploadedPdf = req.file ? await saveQuestionPdf(req.file) : null;
        uploadedPdfUrl = uploadedPdf ? uploadedPdf.url : '';
        const removePdf = req.body.removeAnswerPdf === 'true' || req.body.removeAnswerPdf === 'on';
        Object.assign(existingQuestion, parsed.value, {
            questionNumber,
            answerPdfUrl: uploadedPdf ? uploadedPdf.url : removePdf ? '' : previousPdfUrl || '',
            answerPdfName: uploadedPdf ? uploadedPdf.name : removePdf ? '' : existingQuestion.answerPdfName || ''
        });
        await existingQuestion.save();
        if (previousPdfUrl && previousPdfUrl !== existingQuestion.answerPdfUrl) {
            await cleanupQuestionPdfIfUnused(previousPdfUrl);
        }
        return res.json({
            message: 'Question updated successfully',
            question: publicQuestionDetails(existingQuestion)
        });
    } catch (error) {
        await removeNewQuestionPdf(uploadedPdfUrl);
        if (error && error.code === 11000) {
            return res.status(409).json({ message: 'A question was updated at the same time. Please try again.' });
        }
        console.error('Question update error:', error);
        return res.status(error.statusCode || 500).json({
            message: error.message || 'Unable to update question'
        });
    }
});

function getBlogInput(input) {
    const { title, summary, body, htmlContent, author, imageUrl } = input || {};
    if (htmlContent !== undefined && typeof htmlContent !== 'string') {
        return { error: 'HTML content must be text' };
    }
    let tags = input && input.tags;
    if (typeof tags === 'string') {
        try {
            tags = JSON.parse(tags);
        } catch {
            return { error: 'Tags must be a valid list of text values' };
        }
    }
    if (typeof title !== 'string' || !title.trim() ||
        typeof summary !== 'string' || !summary.trim() ||
        (!(typeof body === 'string' && body.trim()) &&
            !(typeof htmlContent === 'string' && htmlContent.trim()))) {
        return { error: 'Title, summary, and article body are required' };
    }
    if (title.trim().length > 160 || summary.trim().length > 320 ||
        (typeof body === 'string' && body.length > 100000) ||
        (typeof htmlContent === 'string' && htmlContent.length > 100000) ||
        (typeof author === 'string' && author.trim().length > 100)) {
        return { error: 'A text field exceeds the allowed length' };
    }
    if (imageUrl && typeof imageUrl !== 'string') {
        return { error: 'Cover image must be an HTTPS URL or an uploaded blog image' };
    }
    if (imageUrl && !isStoredBlogImage(imageUrl)) {
        try {
            if (new URL(imageUrl).protocol !== 'https:') {
                return { error: 'Cover image must be an HTTPS URL' };
            }
        } catch {
            return { error: 'Cover image must be a valid HTTPS URL' };
        }
    }
    if (tags !== undefined && (!Array.isArray(tags) || tags.length > 10 ||
        tags.some((tag) => typeof tag !== 'string' || tag.trim().length > 40))) {
        return { error: 'Tags must be up to 10 text values, each 40 characters or fewer' };
    }

    const safeBody = sanitizeHtml(typeof body === 'string' ? body : '', blogHtmlOptions);
    const safeHtmlContent = sanitizeHtml(typeof htmlContent === 'string' ? htmlContent : '', pastedHtmlOptions);
    const bodyText = sanitizeHtml(safeBody, { allowedTags: [], allowedAttributes: {} }).trim();
    const htmlText = sanitizeHtml(safeHtmlContent, { allowedTags: [], allowedAttributes: {} }).trim();
    if (!bodyText && !htmlText && !hasRenderableHtmlContent(safeHtmlContent)) {
        return { error: 'Article body must contain readable text' };
    }
    return {
        value: {
            title: title.trim(),
            summary: summary.trim(),
            body: safeBody,
            htmlContent: safeHtmlContent,
            author: typeof author === 'string' && author.trim()
                ? author.trim()
                : 'LegalNotes Editorial Team',
            imageUrl: imageUrl || '',
            tags: (tags || []).map((tag) => tag.trim()).filter(Boolean)
        }
    };
}

function slugFromTitle(title) {
    const slug = title.toLowerCase()
        .normalize('NFKD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '')
        .slice(0, 100);
    if (slug) return slug;
    const titleHash = crypto.createHash('sha256')
        .update(title.normalize('NFKC').trim().toLowerCase())
        .digest('hex')
        .slice(0, 12);
    return `article-${titleHash}`;
}

const defaultFrontendUrl = isHosted
    ? 'https://lownotes.vercel.app'
    : 'http://127.0.0.1:5500';
const frontendUrl = (process.env.FRONTEND_URL || defaultFrontendUrl).replace(/\/+$/, '');

app.get('/api/blogs/search', async (req, res) => {
    const query = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    if (query.length < 2 || query.length > 100) {
        return res.status(400).json({ message: 'Search query must be between 2 and 100 characters' });
    }
    try {
        const expression = new RegExp(escapeRegex(query), 'i');
        const posts = await BlogPost.find({
            published: true,
            $or: [
                { title: expression },
                { summary: expression },
                { body: expression },
                { tags: expression }
            ]
        }).sort({ createdAt: -1 }).limit(10)
            .select('title slug summary author imageUrl tags createdAt');
        return res.json({
            query,
            results: posts.map((post) => toBlogSummary(post, frontendUrl))
        });
    } catch (error) {
        console.error('Blog search error:', error);
        return res.status(500).json({ message: 'Unable to search blog posts' });
    }
});

app.get('/api/blogs', async (req, res) => {
    const requestedLimit = Number.parseInt(req.query.limit, 10);
    const limit = Number.isFinite(requestedLimit) ? Math.min(Math.max(requestedLimit, 1), 50) : 20;
    const page = Math.max(Number.parseInt(req.query.page, 10) || 1, 1);
    try {
        const [posts, total] = await Promise.all([
            BlogPost.find({ published: true })
                .sort({ createdAt: -1 })
                .skip((page - 1) * limit)
                .limit(limit)
                .select('title slug summary author imageUrl tags createdAt'),
            BlogPost.countDocuments({ published: true })
        ]);
        return res.json({
            results: posts.map((post) => toBlogSummary(post, frontendUrl)),
            pagination: { page, limit, total, pages: Math.ceil(total / limit) }
        });
    } catch (error) {
        console.error('Blog listing error:', error);
        return res.status(500).json({ message: 'Unable to load blog posts' });
    }
});

app.get('/api/blogs/:slug', async (req, res) => {
    try {
        const post = await BlogPost.findOne({ slug: req.params.slug, published: true });
        if (!post) return res.status(404).json({ message: 'Blog post not found' });
        return res.json({
            ...toBlogSummary(post, frontendUrl),
            body: sanitizeHtml(post.body, blogHtmlOptions),
            htmlContent: sanitizeHtml(post.htmlContent || '', pastedHtmlOptions),
            articlePdfUrl: toPublicBlogPdfUrl(post.articlePdfUrl),
            articlePdfName: post.articlePdfName || '',
            updatedAt: post.updatedAt
        });
    } catch (error) {
        console.error('Blog post lookup error:', error);
        return res.status(500).json({ message: 'Unable to load this blog post' });
    }
});

app.delete('/api/admin/ictanswer/:slug', requireAdminKey, async (req, res) => {
    try {
        const question = await ICTAnswer.findOneAndDelete({
            slug: req.params.slug,
            published: true
        });
        if (!question) return res.status(404).json({ message: 'Question not found' });
        const warning = await cleanupQuestionPdfIfUnused(question.answerPdfUrl);
        return res.json({ message: `Question deleted successfully${warning}` });
    } catch (error) {
        console.error('Question deletion error:', error);
        return res.status(500).json({ message: 'Unable to delete question' });
    }
});

app.get('/api/admin/blogs', requireAdminKey, async (req, res) => {
    try {
        const posts = await BlogPost.find().sort({ updatedAt: -1 })
            .select('title slug summary body htmlContent author imageUrl articlePdfUrl articlePdfName tags createdAt updatedAt published');
        return res.json({
            results: posts.map((post) => ({
                ...toBlogSummary(post, frontendUrl),
                storedImageUrl: post.imageUrl,
                articlePdfUrl: toPublicBlogPdfUrl(post.articlePdfUrl),
                articlePdfName: post.articlePdfName || '',
                body: sanitizeHtml(post.body, blogHtmlOptions),
                htmlContent: sanitizeHtml(post.htmlContent || '', pastedHtmlOptions),
                updatedAt: post.updatedAt,
                published: post.published
            }))
        });
    } catch (error) {
        console.error('Admin blog listing error:', error);
        return res.status(500).json({ message: 'Unable to load blog posts' });
    }
});

app.post('/api/admin/blogs', requireAdminKey, parseBlogUpload, async (req, res) => {
    const parsed = getBlogInput(req.body);
    if (parsed.error) return res.status(400).json({ message: parsed.error });
    const slug = slugFromTitle(parsed.value.title);
    let uploadedImageUrl = '';
    let uploadedPdfUrl = '';
    try {
        if (req.blogImageFile) {
            uploadedImageUrl = await saveBlogImage(req.blogImageFile);
            parsed.value.imageUrl = uploadedImageUrl;
        }
        if (req.blogPdfFile) {
            const uploadedPdf = await saveBlogPdf(req.blogPdfFile);
            uploadedPdfUrl = uploadedPdf.url;
            parsed.value.articlePdfUrl = uploadedPdf.url;
            parsed.value.articlePdfName = uploadedPdf.name;
        } else {
            parsed.value.articlePdfUrl = '';
            parsed.value.articlePdfName = '';
        }
        const post = await BlogPost.create({ ...parsed.value, slug });
        return res.status(201).json({
            message: 'Blog published successfully',
            post: toBlogSummary(post, frontendUrl)
        });
    } catch (error) {
        if (uploadedImageUrl) await removeNewBlogImage(uploadedImageUrl);
        if (uploadedPdfUrl) await removeNewBlogPdf(uploadedPdfUrl);
        if (error.statusCode) return res.status(error.statusCode).json({ message: error.message });
        if (error && error.code === 11000) {
            return res.status(409).json({ message: 'A blog with this title already exists; choose a different title' });
        }
        console.error('Blog publishing error:', error);
        return res.status(500).json({ message: 'Unable to publish blog post' });
    }
});

app.put('/api/admin/blogs/:id', requireAdminKey, parseBlogUpload, async (req, res) => {
    const parsed = getBlogInput(req.body);
    if (parsed.error) return res.status(400).json({ message: parsed.error });
    const slug = slugFromTitle(parsed.value.title);
    let uploadedImageUrl = '';
    let uploadedPdfUrl = '';
    try {
        const previousPost = await BlogPost.findById(req.params.id);
        if (!previousPost) return res.status(404).json({ message: 'Blog post not found' });
        if (req.blogImageFile) {
            uploadedImageUrl = await saveBlogImage(req.blogImageFile);
            parsed.value.imageUrl = uploadedImageUrl;
        }
        const previousPdfUrl = previousPost.articlePdfUrl || '';
        const removePdf = req.body.removeArticlePdf === 'true' || req.body.removeArticlePdf === 'on';
        if (req.blogPdfFile) {
            const uploadedPdf = await saveBlogPdf(req.blogPdfFile);
            uploadedPdfUrl = uploadedPdf.url;
            parsed.value.articlePdfUrl = uploadedPdf.url;
            parsed.value.articlePdfName = uploadedPdf.name;
        } else if (removePdf) {
            parsed.value.articlePdfUrl = '';
            parsed.value.articlePdfName = '';
        } else {
            parsed.value.articlePdfUrl = previousPdfUrl;
            parsed.value.articlePdfName = previousPost.articlePdfName || '';
        }
        const post = await BlogPost.findByIdAndUpdate(
            req.params.id,
            { ...parsed.value, slug },
            { new: true, runValidators: true }
        );
        if (!post) {
            if (uploadedImageUrl) await removeNewBlogImage(uploadedImageUrl);
            if (uploadedPdfUrl) await removeNewBlogPdf(uploadedPdfUrl);
            return res.status(404).json({ message: 'Blog post not found' });
        }
        const imageCleanupMessage = previousPost.imageUrl !== post.imageUrl
            ? await cleanupBlogImageIfUnused(previousPost.imageUrl)
            : '';
        const pdfCleanupMessage = previousPdfUrl !== post.articlePdfUrl
            ? await cleanupBlogPdfIfUnused(previousPdfUrl)
            : '';
        return res.json({
            message: `Blog updated successfully.${imageCleanupMessage}${pdfCleanupMessage}`,
            post: toBlogSummary(post, frontendUrl)
        });
    } catch (error) {
        if (uploadedImageUrl) await removeNewBlogImage(uploadedImageUrl);
        if (uploadedPdfUrl) await removeNewBlogPdf(uploadedPdfUrl);
        if (error.statusCode) return res.status(error.statusCode).json({ message: error.message });
        if (error && error.code === 11000) {
            return res.status(409).json({ message: 'A blog with this title already exists; choose a different title' });
        }
        if (error && error.name === 'CastError') {
            return res.status(400).json({ message: 'Invalid blog post ID' });
        }
        console.error('Blog update error:', error);
        return res.status(500).json({ message: 'Unable to update blog post' });
    }
});

app.delete('/api/admin/blogs/:id', requireAdminKey, async (req, res) => {
    try {
        const post = await BlogPost.findByIdAndDelete(req.params.id);
        if (!post) return res.status(404).json({ message: 'Blog post not found' });
        const imageCleanupMessage = await cleanupBlogImageIfUnused(post.imageUrl);
        const pdfCleanupMessage = await cleanupBlogPdfIfUnused(post.articlePdfUrl);
        return res.json({ message: `Blog deleted successfully.${imageCleanupMessage}${pdfCleanupMessage}` });
    } catch (error) {
        if (error && error.name === 'CastError') {
            return res.status(400).json({ message: 'Invalid blog post ID' });
        }
        console.error('Blog deletion error:', error);
        return res.status(500).json({ message: 'Unable to delete blog post' });
    }
});

app.listen(PORT, () => {
    console.log(`Server running on http://localhost:${PORT}`);
});
