import { ccStorageTools } from '../extention/storageTools';
import { ccTimeTools, timeTools } from '../extention/timeTools';
import { giftConfig, GiftType, JsonGiftData } from '../json/jsonGift';
import { SaveKey } from './configData';

/**礼包奖励，按 [奖励 ID, 数量] 保存 */
type GiftReward = [itemId: number, amount: number];
/**礼包存档记录，到期时间使用秒级时间戳 */
export type LimitedGift = [giftId: number, expiresAt: number, rewards: GiftReward[]];
/**进入主页的来源 */
export type MainGiftEntry = 'login' | 'battle' | 'guide';
/**当日发放进度，记录当天零点和上次发放的信息 */
type DailyGiftProgress = [dayStart: number, giftId: number, grantedAt: number];
type GiftSaveUpdate = [SaveKey, LimitedGift[] | LimitedGift | DailyGiftProgress | number];

/**每日礼包的配置 ID 范围 */
const firstDailyGiftId = 1;
const lastDailyGiftId = 3;
/**两次每日礼包发放之间的最短间隔 */
const dailyUnlockDelay = 2 * timeTools.Hour;

/**读取仍可领取的限时礼包，并清理过期记录。 */
function getActiveLimitedGifts(now = ccTimeTools.getTime()): LimitedGift[] {
    const saved: LimitedGift[] = ccStorageTools.getData(SaveKey.limitedGifts);
    if (!Array.isArray(saved)) {
        return [];
    }

    const active = saved.filter(gift => gift[1] > now);
    if (active.length !== saved.length) {
        ccStorageTools.setData(SaveKey.limitedGifts, active);
    }
    return active;
}

/**获取限时礼包界面可展示的礼包 */
export function getActiveRegularGifts(): LimitedGift[] {
    return getActiveLimitedGifts().filter(([giftId]) => giftConfig.getGiftData(giftId));
}

/**读取独立存档的新手礼包，过期后清空礼包记录 */
export function getActiveStarterGift(now = ccTimeTools.getTime()): LimitedGift | undefined {
    const gift: LimitedGift = ccStorageTools.getData(SaveKey.starterGift);
    if (!gift) {
        return;
    }
    if (gift[1] > now) {
        return gift;
    }

    ccStorageTools.setData(SaveKey.starterGift, null);
}

/**汇总当前可领取的礼包，供主页刷新入口 */
export function getActiveGifts(): LimitedGift[] {
    const now = ccTimeTools.getTime();
    const limitedGifts = getActiveLimitedGifts(now);
    const starterGift = getActiveStarterGift(now);
    return starterGift ? [starterGift, ...limitedGifts] : limitedGifts;
}

/**回到主页时检查新手礼包与当日礼包，返回本次新发放的礼包。 */
export function grantLimitedGiftsOnMainEntry(entry?: MainGiftEntry): LimitedGift[] {
    if ((entry !== 'login' && entry !== 'battle') || ccStorageTools.getNumberData(SaveKey.gameGuide) !== 1) {
        return [];
    }

    const now = ccTimeTools.getTime();
    const gifts = getActiveLimitedGifts(now);
    const grantedGifts: LimitedGift[] = [];
    const updates: GiftSaveUpdate[] = [];

    // 完成引导后从战斗返回主页时发放一次新手礼包。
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
    // 当天首个礼包可在登录或战斗返回时发放，后续礼包仅在间隔满足后登录时发放。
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

    // 一次保存礼包记录和对应的发放进度。
    if (updates.length > 0) {
        ccStorageTools.setDatas(updates);
    }
    return grantedGifts;
}

/**控制台发放指定礼包，已有有效记录时直接使用 */
export function grantConsoleGift(config: JsonGiftData): LimitedGift | undefined {
    const now = ccTimeTools.getTime();
    if (config.type === GiftType.Starter) {
        const activeGift = getActiveStarterGift(now);
        if (activeGift?.[0] === config.giftId) {
            return activeGift;
        }

        const gift = createGift(config, now);
        if (gift) {
            ccStorageTools.setDatas([
                [SaveKey.starterGift, gift],
                [SaveKey.starterGiftGranted, 1],
            ]);
        }
        return gift;
    }

    const gifts = getActiveLimitedGifts(now);
    const activeGift = gifts.find(([giftId]) => giftId === config.giftId);
    if (activeGift) {
        return activeGift;
    }

    const gift = createGift(config, now);
    if (gift) {
        ccStorageTools.setData(SaveKey.limitedGifts, [...gifts, gift]);
    }
    return gift;
}

/**从限时礼包列表移除已领取的记录 */
export function removeLimitedGift(gift: LimitedGift): void {
    const active = getActiveLimitedGifts();
    ccStorageTools.setData(SaveKey.limitedGifts, active.filter(entry => entry !== gift));
}

/**清空已领取的新手礼包，保留发放标记 */
export function removeStarterGift(gift: LimitedGift): void {
    if (ccStorageTools.getData(SaveKey.starterGift) === gift) {
        ccStorageTools.setData(SaveKey.starterGift, null);
    }
}

/**发放时确定奖励与到期时间，打开礼包界面时直接使用存档中的奖励 */
function createGift(config: JsonGiftData, now: number): LimitedGift | undefined {
    if (!config || !Number.isFinite(config.time) || config.time <= 0) {
        return;
    }

    let rewards: GiftReward[];
    if (config.type === GiftType.Starter) {
        const roleId = Number(config.reward);
        if (config.reward == null || config.reward === '' || !Number.isInteger(roleId) || roleId < 0) {
            return;
        }
        rewards = [[roleId, 1]];
    } else {
        rewards = parseRewards(config.reward);
        // 按物品 ID 去重，抽中后移出随机池。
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

/**解析配置表中的物品奖励，过滤无效的物品 ID 和数量 */
function parseRewards(value: JsonGiftData['reward']): GiftReward[] {
    let rewards: unknown = value;
    if (typeof value === 'string' && value.trim()) {
        try {
            rewards = JSON.parse(value);
        } catch {
            return [];
        }
    }
    if (!Array.isArray(rewards)) {
        return [];
    }

    return rewards.filter((reward): reward is GiftReward =>
        Array.isArray(reward) && Number.isInteger(reward[0]) && reward[0] >= 0
        && Number.isInteger(reward[1]) && reward[1] > 0
    ).map(([itemId, amount]) => [itemId, amount]);
}
