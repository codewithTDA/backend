require('dotenv').config();
const express = require('express');
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const cors = require('cors');
const User = require('./models/User');
const ReviewData = require('./models/ReviewData');

const app = express();

const contactFormDataSchema = new mongoose.Schema({}, {
    strict: false,
    timestamps: true
});
const ContactFormData = mongoose.model('ContactFormData', contactFormDataSchema);

// 1. Middlewares
app.use(express.json()); // Frontend se aane wale JSON data ko padhne ke liye
app.use(express.urlencoded({ extended: true })); // HTML Form data ke liye

// CORS Setup (Apne frontend ke URLs yahan add karein)
app.use(cors({
    origin: ['http://127.0.0.1:5500', 'http://localhost:5500', 'https://lownotes.vercel.app', "*"],
    credentials: true
}));

// 2. MongoDB Connection
mongoose.connect(process.env.MONGO_URI)
    .then(() => console.log('MongoDB Connected Successfully'))
    .catch((err) => console.error('MongoDB Connection Error:', err));

// 3. Register Route (Naya user banane ke liye)
// Token Verify Route
app.get('/api/verify-token', (req, res) => {
    // Header se token nikalein ("Bearer <token>")
    const authHeader = req.headers['authorization'];
    const token = authHeader && authHeader.split(' ')[1];

    if (!token) {
        return res.status(401).json({ valid: false, message: 'No token provided' });
    }

    // Secret key se token ki credibility check karein
    jwt.verify(token, process.env.JWT_SECRET, (err, decodedUser) => {
        if (err) {
            return res.status(403).json({ valid: false, message: 'Token invalid ya expire ho chuka hai' });
        }

        // Token 100% sahi hai
        res.status(200).json({ valid: true, user: decodedUser });
    });
});

app.post('/api/register', async (req, res) => {
    try {
        const { name, email, password } = req.body;

        if (typeof name !== 'string' || !name.trim()) {
            return res.status(400).json({ message: 'Name is required' });
        }

        // Check karein ki user pehle se exist to nahi karta
        const existingUser = await User.findOne({ email });
        if (existingUser) {
            return res.status(400).json({ message: 'User already exists!' });
        }

        // Password ko encrypt (hash) karein
        const salt = await bcrypt.genSalt(10);
        const hashedPassword = await bcrypt.hash(password, salt);

        // Naya user save karein
        const newUser = new User({
            name: name.trim(),
            email,
            password: hashedPassword
        });
        await newUser.save();

        res.status(201).json({ message: 'User registered successfully!' });
        console.log('New user registered:', email); // Backend log
    } catch (error) {
        res.status(500).json({ message: 'Server error', error: error.message });
    }
});

// 4. Login Route (Data receive aur verify karne ke liye)
app.post('/api/login', async (req, res) => {
    try {
        console.log('Login request received:', req.body); // Backend log
        const { email, password } = req.body;
        console.log('Login attempt for:', email); // Backend log

        // User ko database mein dhundhein
        const user = await User.findOne({ email });
        if (!user) {
            return res.status(400).json({ message: 'Invalid email or password' });
        }

        // Password match karein
        const isMatch = await bcrypt.compare(password, user.password);
        if (!isMatch) {
            return res.status(400).json({ message: 'Invalid email or password' });
        }

        // Login successful hone par JWT Token generate karein
        const token = jwt.sign(
            { userId: user._id, email: user.email, name: user.name },
            process.env.JWT_SECRET,
            { expiresIn: '10d' }
        );

        res.status(200).json({
            message: 'Login successful!',
            token,
            user: { id: user._id, name: user.name, email: user.email }
        });
    } catch (error) {
        res.status(500).json({ message: 'Server error', error: error.message });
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
    } catch (error) {
        return res.status(403).json({ message: 'Token invalid ya expire ho chuka hai' });
    }

    if (!decodedUser || typeof decodedUser !== 'object' || typeof decodedUser.name !== 'string' || !decodedUser.name.trim()) {
        return res.status(401).json({ message: 'Token does not contain a valid user name' });
    }

    if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
        return res.status(400).json({ message: 'Review data is required' });
    }

    const { rating } = req.body;
    if (typeof rating !== 'number' || !Number.isFinite(rating)) {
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
    if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body) || Object.keys(req.body).length === 0) {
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

// 5. Server Start
const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
    console.log(`Server running on http://localhost:${PORT}`);
});
