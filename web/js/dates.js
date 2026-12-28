// The virtual dates: names, icons and things to talk about. Shared by the dates page, the chat and Home.
import { el } from './core.js';

export const ACTIVITIES = {
  video: { name: 'Video introduction', icon: 'video', text: 'See and hear each other for the first time. 30 minutes.', ideas: [
    'What made you say yes to this call?', 'What is something your profile does not say about you?', 'What does a normal weekday look like for you?',
    'What do your friends come to you for?', 'What are you hoping to find on HeartLink?', 'What would make a good first meeting in person?'] },
  questions: { name: 'Question and answer', icon: 'question', text: 'Take turns to ask and answer. 20 minutes.', ideas: [
    'What does a perfect day off look like for you?', 'Which meal reminds you of home?', 'What are you proud of that few people know about?',
    'What did you believe as a child that makes you laugh now?', 'Who has shaped you the most, and how?', 'What would you like to learn next?'] },
  coffee: { name: 'Virtual coffee', icon: 'cup', text: 'Make a drink each and catch up. 15 minutes.', ideas: [
    'What are you drinking, and is it your usual?', 'What was the best part of your week?', 'Morning person or night person?',
    'Where would you take me for coffee in your city?', 'What song have you had on repeat?', 'What are you looking forward to this month?'] },
  games: { name: 'Shared interest games', icon: 'games', text: 'Quick games to play in the chat. 30 minutes.', ideas: [
    'Two truths and a lie: write three things about yourself. The other person finds the lie.', 'Describe a film using only emojis. The other person guesses it.',
    'Name something you both like for each letter of your names.', 'Finish my sentence: “The best kind of weekend is…”',
    'Twenty questions: think of a place. The other person asks yes or no questions.', 'Write one line of a story each until it ends.'] },
  quiz: { name: 'Compatibility quiz', icon: 'match', text: 'Both answer, then compare. Just for fun. 20 minutes.', ideas: [
    'Answer at the same time: beach, mountains or city?', 'Answer at the same time: save it or spend it?', 'Answer at the same time: big family gathering or quiet dinner?',
    'Guess the other person’s favourite food, then check.', 'Answer at the same time: plan everything or see what happens?', 'Guess what makes the other person laugh, then check.'] },
  distance: { name: 'Long-distance activity', icon: 'globe', text: 'Do the same thing in two places. 30 minutes.', ideas: [
    'Play the same song at the same moment, then say what it made you think of.', 'Describe what you can see from your window.', 'Teach each other a phrase you use at home.',
    'Cook or eat the same snack and compare.', 'Plan a trip you would take together: where, when and what you would do first.', 'Tell each other about a place in your city that visitors miss.'] },
  challenge: { name: 'Conversation challenge', icon: 'gift', text: 'Go a little deeper, one step at a time. 20 minutes.', ideas: [
    'Share something small that made you smile today.', 'Say one thing you noticed and liked about the other person’s profile.', 'What does a good apology sound like to you?',
    'What do you need when you have had a hard day?', 'What does commitment mean to you?', 'What would you like us to talk about next time?'] },
};
export const NOT_YET = { name: 'Video introduction', icon: 'video', text: 'Opens when video calls are ready.' };
export const callLink = (d) => `/call/?date=${encodeURIComponent(d.id)}`;

const day = new Intl.DateTimeFormat(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const hour = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit' });
export const when = (d) => `${day.format(new Date(d.startAt))} to ${hour.format(new Date(d.endAt))}`; // always this device's own time
export const isOpen = (d) => ['invited', 'accepted', 'live'].includes(d.state);

export function icon(name) {
  const box = el('span', '', 'date-icon');
  box.innerHTML = `<svg class="icon" aria-hidden="true"><use href="/assets/icons.svg#${name}"></use></svg>`;
  return box;
}
