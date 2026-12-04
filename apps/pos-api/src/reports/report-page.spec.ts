import { namesInOrder, pageWindow } from './report-page';

describe('report paging (design 71 rule 5)', () => {
  it('reads one page by LIMIT and OFFSET', () => {
    expect(pageWindow({ page: 1, perPage: 20 })).toEqual({
      offset: 0,
      limit: 20,
    });
    expect(pageWindow({ page: 3, perPage: 20 })).toEqual({
      offset: 40,
      limit: 20,
    });
  });

  it('never reads past the cap of a capped report, so a page holds only rows of the whole answer', () => {
    expect(pageWindow({ page: 50, perPage: 100 }, 5000)).toEqual({
      offset: 4900,
      limit: 100,
    });
    expect(pageWindow({ page: 3, perPage: 30 }, 70)).toEqual({
      offset: 60,
      limit: 10,
    });
    expect(pageWindow({ page: 51, perPage: 100 }, 5000)).toEqual({
      offset: 5000,
      limit: 0,
    });
  });

  it('keeps each cashier name once, in the order of its first row', () => {
    expect(namesInOrder(['Rina', 'Pemilik', 'Rina', 'Budi'])).toEqual([
      'Rina',
      'Pemilik',
      'Budi',
    ]);
  });
});
