import { ccResTools } from "../extention/resTools";
import { GameEvent, SaveKey } from "../manager/configData";
import { ccStorageTools } from "../extention/storageTools";
import { gm } from "../manager/gm";
import { uiMgr } from "../manager/UIManager";

const stringTableFields: { [tableName: string]: string[] } = {
    agentRole: ['weaponId', 'helmetId', 'armorId'],
    arms: ['name', 'chaseTime'],
    boss: ['name', 'desc'],
    common: ['key', 'value'],
    container: ['name', 'fontColor', 'probabilityWeight', 'itemNumWeight'],
    equipment: ['name'],
    item: ['name'],
    map: ['name', 'rewardList', 'equipList', 'agentList'],
    nickname: ['nickname'],
    props: ['name'],
    rank: ['name'],
    role: ['name', 'infoDesc'],
    roleLevel: ['passiveValue', 'initiativeValue', 'passiveDesc', 'initiativeDesc', 'passiveUpgradeDesc', 'initiativeUpgradeDesc', 'upgradeItem'],
    roleSkin: ['name'],
    sign: ['reward'],
    task: ['reward'],
    taskType: ['desc'],
    weapons: ['name', 'effectName'],
};

export class jsonBase {
    /** 表格名称 */
    tableName: string = "";
    /** 表格路径 */
    protected jsonPath: string = "";
    /**表格链接1 */
    protected tableUrl1: string = "";
    /**表格链接2 */
    protected tableUrl2: string = "";
    /** 表格数据 */
    protected data: any;
    /**是否派发过表格加载完成事件 */
    protected isTableLoadComplete = false;
    private tableDataTask: Promise<any[]> = null;

    /**预加载表格并复用加载任务，失败后允许下次重试 */
    preloadTable(bundleReady: Promise<void> = Promise.resolve()): Promise<any[]> {
        if (!this.tableDataTask) {
            this.tableDataTask = this.fetchTableData(bundleReady).catch(error => {
                this.tableDataTask = null;
                throw error;
            });
        }
        return this.tableDataTask;
    }

    /**根据配置选择线上或本地表格，返回表格数据数组 */
    private async fetchTableData(bundleReady: Promise<void>): Promise<any[]> {
        if (this.tableUrl1 && ccStorageTools.getNumberData(SaveKey.useLocalTable) !== 1) {
            //线上表格并行加载，按链接顺序合并数据
            const tableUrls = [this.tableUrl1, this.tableUrl2].filter(Boolean);
            const loadTasks: Promise<JSON>[] = [];
            for (const tableUrl of tableUrls) {
                const versionedUrl = tableUrl.replace(/^([^?#]+)\.json(?=[?#]|$)/, (_, path) => `${path}${gm.version}.json`);
                loadTasks.push(ccResTools.loadJsonByUrl(versionedUrl));
            }

            const tables = await Promise.all(loadTasks);
            let rows: any[] = [];
            for (const table of tables) {
                const tableRows = this.normalizeRemoteData(table);
                rows = rows.concat(tableRows);
            }
            return rows;
        }
        //本地表格等资源包就绪后再读取
        await bundleReady;
        const table = await ccResTools.loadJson(uiMgr.resBundle, this.jsonPath);
        return Object.values(table);
    }

    /**读取预加载结果，保存表格数据并执行加载完成回调 */
    async initTable() {
        this.data = await this.preloadTable();
        this.tableLoadComplete();
        if(gm.isDebug){
            console.warn(this.tableName, 'JSON 数据:', this.data);
        }
    }

    /**将线上表格整理成数组，保留指定字符串字段，其余字段中的有效数字字符串转为数字 */
    private normalizeRemoteData(tableData: any): any[] {
        const rows = Array.isArray(tableData) ? tableData : Object.values(tableData);
        const stringFields = new Set(stringTableFields[this.tableName] ?? []);
        return rows.map(row => {
            const normalizedRow = { ...row };
            for (const field of Object.keys(normalizedRow)) {
                //配置中声明为字符串的字段保留原值
                if (stringFields.has(field)) {
                    continue;
                }
                const value = normalizedRow[field];
                if (typeof value !== 'string' || value.trim() === '') {
                    continue;
                }
                const numberValue = Number(value);
                if (Number.isFinite(numberValue)) {
                    normalizedRow[field] = numberValue;
                }
            }
            return normalizedRow;
        });
    }

    /**表格处理 */
    protected processTableData() {

    }

    /**表格加载结束回调 */
    protected tableLoadComplete() {
        this.processTableData();
        if (!this.isTableLoadComplete) {
            this.isTableLoadComplete = true;
            gm.Event.emit(GameEvent.loadTable, this.tableName);
        }
    }

    /** 编号【KEY】 */
    id: number = 0;
}


