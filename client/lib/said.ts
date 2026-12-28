// One finding, said in every language and at every level that an explanation can have. Written by hand.
export const SAID = {
  English: ['en', 'The loop starts at 1, so the first student is never checked.'],
  हिन्दी: ['hi', 'लूप 1 से शुरू होता है, इसलिए पहले छात्र की जाँच कभी नहीं होती।'],
  বাংলা: ['bn', 'লুপটি 1 থেকে শুরু হয়, তাই প্রথম ছাত্রকে কখনও দেখা হয় না।'],
  தமிழ்: ['ta', 'சுழற்சி 1 இல் தொடங்குவதால், முதல் மாணவர் சரிபார்க்கப்படுவதே இல்லை.'],
  తెలుగు: ['te', 'లూప్ 1 నుండి మొదలవుతుంది, కాబట్టి మొదటి విద్యార్థిని ఎప్పుడూ తనిఖీ చేయదు.'],
  मराठी: ['mr', 'लूप 1 पासून सुरू होतो, त्यामुळे पहिल्या विद्यार्थ्याची तपासणी कधीच होत नाही.'],
} as const;
export const LEVEL_SAID = {
  beginner: 'Counting starts at 0, so place 1 is the second student. Your loop begins there, and the first student is never checked. Let it start at 0.',
  intermediate: 'range(1, len(marks)) skips index 0, so the first student is never checked. Go over the marks directly instead.',
  expert: 'Off by one: index 0 is skipped.',
} as const;
