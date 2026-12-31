import { ccStorageTools } from '../extention/storageTools';
import { ccTimeTools, timeTools } from '../extention/timeTools';
import { propsConfig } from '../json/jsonProps';
import { JsonTaskData, taskConfig } from '../json/jsonTask';
import { JsonTaskTargetData, taskTargetConfig } from '../json/jsonTaskTarget';
import { GameEvent, SaveKey } from './configData';
import { gm } from './gm';

export enum DailyTaskType {
    login = 0,
    killBoss = 1,
    earnSilver = 2,
    killEnemy = 3,
    openBox = 4,
    spendSilver = 5,
    spendGold = 6,
    watchAd = 7,
    online = 8,
}

export const dailyActivityItemId = 400001;

interface DailyTaskData {
    day: number;
    progress: Partial<Record<DailyTaskType, number>>;
    props: Record<number, number>;
    claimedTasks: number[];
    claimedTargets: number[];
}

export class dailyTaskManager {
    private data: DailyTaskData = null;
    private isForeground = true;
    private onlineTime = 0;

    initData() {
        if (this.data) return;
        this.data = ccStorageTools.getData(SaveKey.dailyTask);
        this.getData();
        if (this.isForeground) this.onlineTime = Date.now();
    }

    private getData(): DailyTaskData {
        const day = ccTimeTools.getCurrentTime();
        if (this.data?.day !== day) {
            this.data = { day, progress: { [DailyTaskType.login]: 1 }, props: {}, claimedTasks: [], claimedTargets: [] };
            this.saveData();
        }
        return this.data;
    }

    private saveData() {
        ccStorageTools.setData(SaveKey.dailyTask, this.data);
    }

    setForeground(isForeground: boolean) {
        if (this.isForeground === isForeground) return;
        this.updateOnlineTime(!isForeground);
        this.isForeground = isForeground;
        this.onlineTime = isForeground && this.data ? Date.now() : 0;
    }

    updateOnlineTime(save = false) {
        if (!this.onlineTime) return;
        const now = Date.now();
        const { day, progress } = this.getData();
        const elapsed = now - Math.max(this.onlineTime, day * 1000);
        this.onlineTime = now;
        const previous = progress[DailyTaskType.online] ?? 0;
        const current = previous + Math.max(0, elapsed);
        if (elapsed > 0) progress[DailyTaskType.online] = current;
        const minute = timeTools.Minute * 1000;
        const progressChanged = Math.floor(current / minute) !== Math.floor(previous / minute);
        if (save || progressChanged) this.saveData();
        if (progressChanged) gm.Event?.emit(GameEvent.refreshDailyTask);
    }

    addProgress(type: DailyTaskType, num = 1) {
        if (!this.data || !Number.isFinite(num) || num <= 0) return;
        const { progress } = this.getData();
        progress[type] = (progress[type] ?? 0) + num;
        this.saveData();
        gm.Event?.emit(GameEvent.refreshDailyTask);
    }

    getProgress(type: DailyTaskType): number {
        const num = this.getData().progress[type] ?? 0;
        return type === DailyTaskType.online ? Math.floor(num / (timeTools.Minute * 1000)) : num;
    }

    getTaskGoal(task: JsonTaskData): number {
        return task.taskType === DailyTaskType.login ? 1 : Number(task.value);
    }

    getPropNum(itemId: number): number {
        return this.getData().props[itemId] ?? 0;
    }

    addProp(itemId: number, num: number): boolean {
        if (propsConfig.getDataByItemId(itemId)?.type !== 1) return false;
        const { props } = this.getData();
        props[itemId] = (props[itemId] ?? 0) + num;
        this.saveData();
        gm.Event?.emit(GameEvent.refreshDailyTask);
        return true;
    }

    canClaimTask(task: JsonTaskData): boolean {
        return !this.isClaimed(task.id) && this.getProgress(task.taskType) >= this.getTaskGoal(task);
    }

    canClaimTarget(target: JsonTaskTargetData): boolean {
        return !this.isClaimed(target.id, true) && this.getPropNum(dailyActivityItemId) >= target.target;
    }

    hasClaimableReward(): boolean {
        if (!this.data) return false;
        return taskConfig.getAllData().some(task => task.type === 0 && this.canClaimTask(task)) ||
            taskTargetConfig.getDataByType(0).some(target => this.canClaimTarget(target));
    }

    isClaimed(id: number, isTarget = false): boolean {
        const data = this.getData();
        return (isTarget ? data.claimedTargets : data.claimedTasks).includes(id);
    }

    markClaimed(id: number, isTarget = false) {
        const data = this.getData();
        (isTarget ? data.claimedTargets : data.claimedTasks).push(id);
        this.saveData();
        gm.Event?.emit(GameEvent.refreshDailyTask);
    }
}

export let dailyTaskMgr = new dailyTaskManager();
