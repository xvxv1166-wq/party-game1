export const CONSTANTS = {
    VALID_HOST_KEYS: ['TG-8F3K-29QX', 'SUPER-HOST-2025', 'DEMO-50'],
    MAX_PLAYERS_FREE: 10,
    MAX_PLAYERS_PREMIUM: 50,
    STORAGE_KEYS: {
        HOST_PREMIUM: 'game_is_premium__host',
        ROOM_PREFIX: 'game_room_'
    },
    GAME_STATUS: {
        LOBBY: 'LOBBY',
        COUNTDOWN: 'COUNTDOWN',
        PLAYING: 'PLAYING',
        LEADERBOARD: 'LEADERBOARD',
        FINISHED: 'FINISHED'
    },
    QUESTION_TIME: 15, // seconds
    DEFAULT_QUESTIONS: [
        {
            text: "台灣最高的山是哪一座？",
            options: ["陽明山", "玉山", "阿里山", "雪山"],
            correct: 1
        },
        {
            text: "「行人優先」標誌是什麼形狀？",
            options: ["圓形", "三角形", "方形", "菱形"],
            correct: 2
        },
        {
            text: "珍珠奶茶起源於哪個國家/地區？",
            options: ["日本", "台灣", "泰國", "香港"],
            correct: 1
        },
        {
            text: "地球上最大的海洋是？",
            options: ["大西洋", "印度洋", "太平洋", "北冰洋"],
            correct: 2
        },
        {
            text: "哪一種動物不會跳？",
            options: ["大象", "袋鼠", "兔子", "青蛙"],
            correct: 0
        }
    ]
};
