import { ccResTools } from "../extention/resTools";
import { GameEvent, SaveKey } from "../manager/configData";
import { ccStorageTools } from "../extention/storageTools";
import { gm } from "../manager/gm";
import { uiMgr } from "../manager/UIManager";

const stringTableFields: { [tableName: string]: string[] } = {
    arms: ['name', 'chaseTime'],
    boss: ['name', 'desc'],
    common: ['key', 'value'],
    container: ['name', 'fontColor', 'probabilityWeight', 'itemNumWeight'],
    equipment: ['name'],
    item: ['name'],
    map: ['name', 'rewardList', 'equipList', 'agentList'],
    nickname: ['nickname'],
    rank: ['name'],
    role: ['name', 'infoDesc'],
    roleLevel: ['passiveValue', 'initiativeValue', 'passiveDesc', 'initiativeDesc', 'passiveUpgradeDesc', 'initiativeUpgradeDesc', 'upgradeItem'],
    roleSkin: ['name'],
    sign: ['reward'],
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

    preloadTable(bundleReady: Promise<void> = Promise.resolve()): Promise<any[]> {
        if (!this.tableDataTask) {
            this.tableDataTask = this.fetchTableData(bundleReady).catch(error => {
                this.tableDataTask = null;
                throw error;
            });
        }
        return this.tableDataTask;
    }

    private async fetchTableData(bundleReady: Promise<void>): Promise<any[]> {
        if (this.tableUrl1 && ccStorageTools.getNumberData(SaveKey.useLocalTable) !== 1) {
            const sources = [this.tableUrl1, this.tableUrl2].filter(Boolean);
            const tables = await Promise.all(sources.map(url => {
                const versionedUrl = url.replace(/^([^?#]+)\.json(?=[?#]|$)/, (_, path) => `${path}${gm.version}.json`);
                return ccResTools.loadJsonByUrl(versionedUrl);
            }));
            return tables.reduce<any[]>((rows, table) => rows.concat(this.normalizeRemoteData(table)), []);
        }
        await bundleReady;
        const table = await ccResTools.loadJson(uiMgr.resBundle, this.jsonPath);
        return Object.values(table);
    }

    async initTable() {
        this.data = await this.preloadTable();
        this.tableLoadComplete();
        if(gm.isDebug){
            console.warn(this.tableName, 'JSON 数据:', this.data);
        }
    }

    private normalizeRemoteData(tableData: any): any[] {
        const rows = Array.isArray(tableData) ? tableData : Object.values(tableData);
        const stringFields = new Set(stringTableFields[this.tableName] ?? []);
        return rows.map(row => {
            const normalizedRow = { ...row };
            for (const field of Object.keys(normalizedRow)) {
                if (stringFields.has(field)) continue;
                const value = normalizedRow[field];
                if (typeof value === 'string' && value.trim() !== '' && Number.isFinite(Number(value))) {
                    normalizedRow[field] = Number(value);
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


