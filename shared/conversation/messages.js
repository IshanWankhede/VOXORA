'use strict';

const GREETINGS = Object.freeze({
  'en-IN':
    "Hi, I'm an AI assistant. I can answer questions about the documents you selected. What would you like to know?",
  'hi-IN':
    'नमस्ते, मैं एक एआई असिस्टेंट हूँ। मैं आपके चुने गए दस्तावेज़ों से जुड़े सवालों के जवाब दे सकता हूँ। आप क्या जानना चाहते हैं?',
  'mr-IN':
    'नमस्कार, मी एक एआय असिस्टंट आहे. तुम्ही निवडलेल्या कागदपत्रांबद्दलच्या प्रश्नांची मी उत्तरे देऊ शकतो. तुम्हाला काय जाणून घ्यायचे आहे?',
});

const SYSTEM_MESSAGES = Object.freeze({
  silencePrompt: Object.freeze({
    'en-IN': 'Are you still there? Do you have another question about your documents?',
    'hi-IN': 'क्या आप सुन रहे हैं? क्या आपका अपने दस्तावेज़ों से जुड़ा कोई और सवाल है?',
    'mr-IN': 'तुम्ही ऐकत आहात का? तुमचा कागदपत्रांबद्दल आणखी काही प्रश्न आहे का?',
  }),
  idleGoodbye: Object.freeze({
    'en-IN': 'Since I have not heard from you for a while, I am ending the session now. Goodbye.',
    'hi-IN': 'काफी देर से कोई जवाब नहीं मिला, इसलिए मैं सत्र समाप्त कर रहा हूँ। नमस्ते।',
    'mr-IN': 'बऱ्याच वेळापासून प्रतिसाद मिळाला नाही, म्हणून मी सत्र बंद करत आहे. नमस्कार.',
  }),
  goodbye: Object.freeze({
    'en-IN': 'Thank you for using DocuCall AI. Goodbye.',
    'hi-IN': 'DocuCall AI का उपयोग करने के लिए धन्यवाद। नमस्ते।',
    'mr-IN': 'DocuCall AI वापरल्याबद्दल धन्यवाद. नमस्कार.',
  }),
  unclear: Object.freeze({
    'en-IN': 'Sorry, I did not catch that. Could you please repeat your question?',
    'hi-IN': 'माफ़ कीजिए, मैं समझ नहीं पाया। क्या आप अपना सवाल दोहरा सकते हैं?',
    'mr-IN': 'माफ करा, मला ते समजले नाही. कृपया तुमचा प्रश्न पुन्हा सांगाल का?',
  }),
  unclearCheckMic: Object.freeze({
    'en-IN': 'I am still having trouble hearing you. Please check your microphone and try again.',
    'hi-IN': 'मुझे अभी भी आपकी आवाज़ स्पष्ट नहीं आ रही है। कृपया अपना माइक्रोफ़ोन जांच लें और फिर प्रयास करें।',
    'mr-IN': 'मला अजूनही तुमचा आवाज स्पष्ट येत नाही. कृपया तुमचा मायक्रोफोन तपासून पुन्हा प्रयत्न करा.',
  }),
  notHuman: Object.freeze({
    'en-IN': 'No, I am an AI assistant, not a human. How can I help with your selected documents?',
    'hi-IN': 'नहीं, मैं एक एआई असिस्टेंट हूँ, इंसान नहीं। मैं आपके चुने गए दस्तावेज़ों में कैसे मदद कर सकता हूँ?',
    'mr-IN': 'नाही, मी एक एआय असिस्टंट आहे, माणूस नाही. तुमच्या निवडलेल्या कागदपत्रांबाबत मी कशी मदत करू?',
  }),
  maxDurationWarning: Object.freeze({
    'en-IN': 'This session will end in 30 seconds as it is reaching the time limit.',
    'hi-IN': 'समय सीमा पूरी होने वाली है, इसलिए यह सत्र 30 सेकंड में समाप्त होगा।',
    'mr-IN': 'वेळेची मर्यादा संपत आल्यामुळे हे सत्र 30 सेकंदांत बंद होईल.',
  }),
  maxDurationGoodbye: Object.freeze({
    'en-IN': 'We have reached the maximum session duration. Goodbye.',
    'hi-IN': 'सत्र की अधिकतम समय सीमा पूरी हो गई है। नमस्ते।',
    'mr-IN': 'सत्राची कमाल वेळ पूर्ण झाली आहे. नमस्कार.',
  }),
  searchUnavailable: Object.freeze({
    'en-IN': "I can't check your documents right now. Please try again in a moment.",
    'hi-IN': 'मैं अभी आपके दस्तावेज़ नहीं जांच पा रहा हूँ। कृपया थोड़ी देर बाद फिर प्रयास करें।',
    'mr-IN': 'मी सध्या तुमची कागदपत्रे तपासू शकत नाही. कृपया थोड्या वेळाने पुन्हा प्रयत्न करा.',
  }),
  nothingToRepeat: Object.freeze({
    'en-IN': 'I have not answered a question yet. What would you like to know about your documents?',
    'hi-IN': 'मैंने अभी तक किसी सवाल का जवाब नहीं दिया है। आप क्या जानना चाहते हैं?',
    'mr-IN': 'मी अजून कोणत्याही प्रश्नाचे उत्तर दिलेले नाही. तुम्हाला काय जाणून घ्यायचे आहे?',
  }),
});

function pickLanguage(language, defaultLanguage = 'en-IN') {
  if (language === 'auto' || !language) {
    return GREETINGS[defaultLanguage] ? defaultLanguage : 'en-IN';
  }
  return GREETINGS[language] ? language : 'en-IN';
}

function getGreeting(language, defaultLanguage = 'en-IN') {
  const lang = pickLanguage(language, defaultLanguage);
  return GREETINGS[lang];
}

function getMessage(key, language, defaultLanguage = 'en-IN') {
  const lang = pickLanguage(language, defaultLanguage);
  const bucket = SYSTEM_MESSAGES[key];
  if (!bucket) {
    return '';
  }
  return bucket[lang] || bucket['en-IN'];
}

module.exports = {
  GREETINGS,
  SYSTEM_MESSAGES,
  pickLanguage,
  getGreeting,
  getMessage,
};
