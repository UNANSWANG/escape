import { ccStorageTools } from '../extention/storageTools';
import { ccTimeTools, timeTools } from '../extention/timeTools';
import { giftConfig, GiftType, JsonGiftData } from '../json/jsonGift';
import { SaveKey } from './configData';

type GiftReward = [itemId: number, amount: number];
export type LimitedGift = [giftId: number, expiresAt: number, rewards: GiftReward[]];
export type MainGiftEntry = 'login' | 'battle' | 'guide';
type DailyGiftProgress = [dayStart: number, giftId: number, grantedAt: number];
type GiftSaveUpdate = [SaveKey, LimitedGift[] | LimitedGift | DailyGiftProgress | number];

const firstDailyGiftId = 1;
const lastDailyGiftId = 3;
const dailyUnlockDelay = 2 * timeTools.Hour;

/**读取仍可领取的限时礼包，并清理过期记录。 */
function getActiveLimitedGifts(now = ccTimeTools.getTime()): LimitedGift[] {
    const saved: LimitedGift[] = ccStorageTools.getData(SaveKey.limitedGifts);
    if (!Array.isArray(saved)) return [];
    const active = saved.filter(gift => gift[1] > now);
    if (active.length !== saved.length) ccStorageTools.setData(SaveKey.limitedGifts, active);
    return active;
}

export function getActiveRegularGifts(): LimitedGift[] {
    return getActiveLimitedGifts().filter(([giftId]) => giftConfig.getGiftData(giftId));
}

export function getActiveStarterGift(now = ccTimeTools.getTime()): LimitedGift | undefined {
    const gift: LimitedGift = ccStorageTools.getData(SaveKey.starterGift);
    if (gift && gift[1] > now) return gift;
    if (gift) ccStorageTools.setData(SaveKey.starterGift, null);
}

export function getActiveGifts(): LimitedGift[] {
    const now = ccTimeTools.getTime();
    const limitedGifts = getActiveLimitedGifts(now);
    const starterGift = getActiveStarterGift(now);
    return starterGift ? [starterGift, ...limitedGifts] : limitedGifts;
}

/**回到主页时检查新手礼包与当日礼包，返回本次新发放的礼包。 */
export function grantLimitedGiftsOnMainEntry(entry?: MainGiftEntry): LimitedGift[] {
    if ((entry !== 'login' && entry !== 'battle') || ccStorageTools.getNumberData(SaveKey.gameGuide) !== 1) return [];

    const now = ccTimeTools.getTime();
    const gifts = getActiveLimitedGifts(now);
    const grantedGifts: LimitedGift[] = [];
    const updates: GiftSaveUpdate[] = [];
    if (entry === 'battle' && ccStorageTools.getNumberData(SaveKey.starterGiftGranted) !== 1) {
        const config = giftConfig.tableData?.find(row => row.type === GiftType.Starter);
        const starterGift = createGift(config, now);
        if (starterGift) {
            grantedGifts.push(starterGift);
            updates.push([SaveKey.starterGiftGranted, 1], [SaveKey.starterGift, starterGift]);
        }
    }

    const today = ccTimeTools.getCurrentTime();
    const progress: DailyGiftProgress = ccStorageTools.getData(SaveKey.dailyGiftProgress);
    const nextGiftId = progress?.[0] === today ? progress[1] + 1 : firstDailyGiftId;
    const canUnlock = nextGiftId === firstDailyGiftId
        || (entry === 'login' && now - progress[2] >= dailyUnlockDelay);
    if (canUnlock && nextGiftId <= lastDailyGiftId) {
        const gift = createGift(giftConfig.getGiftData(nextGiftId), now);
        if (gift) {
            grantedGifts.push(gift);
            updates.push([SaveKey.dailyGiftProgress, [today, nextGiftId, now]]);
            updates.push([SaveKey.limitedGifts, [...gifts, gift]]);
        }
    }

    if (updates.length > 0) ccStorageTools.setDatas(updates);
    return grantedGifts;
}

export function removeLimitedGift(gift: LimitedGift): void {
    const active = getActiveLimitedGifts();
    ccStorageTools.setData(SaveKey.limitedGifts, active.filter(entry => entry !== gift));
}

export function removeStarterGift(gift: LimitedGift): void {
    if (ccStorageTools.getData(SaveKey.starterGift) === gift) {
        ccStorageTools.setData(SaveKey.starterGift, null);
    }
}

function createGift(config: JsonGiftData, now: number): LimitedGift | undefined {
    if (!config || !Number.isFinite(config.time) || config.time <= 0) return;

    let rewards: GiftReward[];
    if (config.type === GiftType.Starter) {
        const roleId = Number(config.reward);
        if (config.reward == null || config.reward === '' || !Number.isInteger(roleId) || roleId < 0) return;
        rewards = [[roleId, 1]];
    } else {
        rewards = parseRewards(config.reward);
        const randomPool = new Map(parseRewards(config.randomReward).map(reward => [reward[0], reward]));
        const options = Array.from(randomPool.values());
        const count = Math.min(options.length, Math.floor(config.randomRewardCount || 0));
        for (let index = 0; index < count; index++) {
            const pickedIndex = Math.floor(Math.random() * options.length);
            rewards.push(options.splice(pickedIndex, 1)[0]);
        }
    }
    return [config.giftId, now + config.time * timeTools.Hour, rewards];
}

function parseRewards(value: JsonGiftData['reward']): GiftReward[] {
    let rewards: unknown = value;
    if (typeof value === 'string' && value.trim()) {
        try {
            rewards = JSON.parse(value);
        } catch {
            return [];
        }
    }
    return Array.isArray(rewards) ? rewards.filter((reward): reward is GiftReward =>
        Array.isArray(reward) && Number.isInteger(reward[0]) && reward[0] >= 0
        && Number.isInteger(reward[1]) && reward[1] > 0
    ).map(([itemId, amount]) => [itemId, amount]) : [];
}
